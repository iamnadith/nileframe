import { DashboardConnection, PanelApplicationAccess } from './ConnectionPage';
import { render, screen } from '@testing-library/react';
import ConnectedApplicationsList, {
  type ApplicationAccess,
} from './ConnectedApplicationsList';

jest.mock('./actions', () => ({
  approveDashboardApplication: jest.fn(),
  setPanelApplication: jest.fn(),
}));

jest.mock('@/integrations/authorization/actions', () => ({
  approveProject: jest.fn(),
  revokeProject: jest.fn(),
}));

const application: ApplicationAccess = {
  requestId: 'fc7e7eb0-7556-4c7c-9a25-73ff6bd22e95',
  clientId: 'nf_client_' + 'a'.repeat(32),
  name: 'First application',
  grantId: '230bf739-7ebe-4ff6-8d94-d51da1da36f0',
  scopes: ['media:upload', 'media:metadata'],
  status: 'connected',
  canApprove: false,
  dashboardOrigin: 'https://dashboard.example.test',
  installationId: 'ee3e8bce-9ac2-45f5-8198-295b15c41313',
};

it('lists multiple applications and binds each action to its own request', () => {
  const pending: ApplicationAccess = {
    ...application,
    requestId: 'cdf76c51-cab9-4279-a755-69e7eda642d0',
    clientId: 'nf_client_' + 'b'.repeat(32),
    name: 'Second application',
    scopes: ['media:upload'],
    status: 'pending',
    canApprove: true,
  };
  render(<ConnectedApplicationsList
    applications={[application, pending]}
    owner="operator@example.test"
  />);
  expect(screen.getByRole('heading', { name: application.name })).toBeTruthy();
  expect(screen.getByRole('heading', { name: pending.name })).toBeTruthy();
  expect(screen.getAllByText('Panel account: operator@example.test'))
    .toHaveLength(2);
  const revoke = screen.getByRole('button', { name: 'Revoke access' });
  const approve = screen.getByRole('button', { name: 'Approve application' });
  expect(revoke.closest('form')?.querySelector('input')?.value)
    .toBe(application.requestId);
  expect(approve.closest('form')?.querySelector('input')?.value)
    .toBe(pending.requestId);
  expect(screen.getByText('Synchronize metadata')).toBeTruthy();
  expect(screen.getAllByText('Upload media')).toHaveLength(2);
  expect(screen.getAllByText(application.clientId)).toHaveLength(1);
  expect(screen.getAllByText(application.grantId)).toHaveLength(2);
});

it('never labels a revoked application as connected or invents reapproval', () => {
  render(<ConnectedApplicationsList
    applications={[{ ...application, status: 'revoked', canApprove: false }]}
    owner="operator@example.test"
  />);
  expect(screen.getByText('Revoked', { exact: true })).toBeTruthy();
  expect(screen.queryByText('Connected', { exact: true })).toBeNull();
  expect(screen.queryByRole('button', { name: /approve/i })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Revoke access' })).toBeNull();
  expect(screen.getByText('Open the application to request access again.'))
    .toBeTruthy();
});

it('offers explicit reapproval only for a current request', () => {
  render(<ConnectedApplicationsList
    applications={[{ ...application, status: 'revoked', canApprove: true }]}
    owner="operator@example.test"
  />);
  expect(screen.getByRole('button', { name: 'Approve again' })).toBeTruthy();
});

it('shows the system connection without a user grant and restricts management', () => {
  const system = {
    dashboard: 'https://dashboard.example.test',
    installationId: application.installationId!,
    status: 'connected' as const, lastSync: '2026-09-05T10:00:00Z', apps: [],
  };
  const { rerender } = render(<DashboardConnection system={system} manage={false} />);
  expect(screen.getByText('Nileframe Dashboard')).toBeTruthy();
  expect(screen.getByText('Connected')).toBeTruthy();
  expect(screen.queryByText('Manage connection')).toBeNull();
  rerender(<DashboardConnection system={{ ...system, status: 'paused' }} manage />);
  expect(screen.getByText('Sync paused')).toBeTruthy();
  expect(screen.getByText('Manage connection').closest('a')?.getAttribute('href'))
    .toBe('/admin/settings/access');
});

it('opens a Dashboard application before it has a local approval request', () => {
  render(<ConnectedApplicationsList owner="admin@example.test" applications={[{
    ...application, requestId: '', status: 'pending', dashboardGrant: true,
    canApprove: true, availability: 'active',
  }]} />);
  expect(screen.getByRole('link', { name: /View access/ }).getAttribute('href'))
    .toBe('/integrations/approve?client=' + application.clientId);
  expect(screen.getByRole('button', { name: 'Approve application' })
    .closest('form')?.querySelector<HTMLInputElement>('[name=grant]')?.value)
    .toBe(application.grantId);
});

it('links the panel-wide directory to the same access page without exposing a personal grant', () => {
  const entry = { name: 'Nileframe Flow', clientId: application.clientId, blocked: false };
  const system = {
    dashboard: 'https://dashboard.example.test',
    installationId: application.installationId!,
    status: 'connected' as const, lastSync: '2026-10-05T10:00:00Z', apps: [entry],
  };
  const { rerender } = render(<DashboardConnection system={system} manage={false} />);
  expect(screen.queryByText(entry.name)).toBeNull();
  expect(screen.queryByText(system.installationId)).toBeNull();
  rerender(<DashboardConnection system={system} manage />);
  expect(screen.getByRole('link', { name: /View panel access/ }).getAttribute('href'))
    .toBe('/integrations/approve?client=' + entry.clientId);
  rerender(<PanelApplicationAccess app={entry} system={system} />);
  expect(screen.queryByText(application.grantId)).toBeNull();
  expect(screen.getByText('Block on this panel').closest('form')
    ?.querySelector<HTMLInputElement>('[name=client]')?.value).toBe(entry.clientId);
  rerender(<PanelApplicationAccess app={{ ...entry, blocked: true }} system={system} />);
  expect(screen.getByText('Restore on this panel').closest('form')
    ?.querySelector<HTMLInputElement>('[name=operation]')?.value).toBe('restore');
});

it('keeps an existing approval revocable without accepting additional permissions', () => {
  const pending = {
    ...application, approvedScopes: ['media:upload'], status: 'pending' as const, canApprove: true,
  };
  const { rerender } = render(<ConnectedApplicationsList owner="member@test" applications={[pending]} />);
  expect(screen.getByText('Previously approved on this panel')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Approve application' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Revoke access' }).closest('form')
    ?.querySelector<HTMLInputElement>('[name=request]')?.value).toBe(pending.requestId);
  rerender(<ConnectedApplicationsList owner="member@test" applications={[{
    ...pending, availability: 'restricted', canApprove: false,
  }]} />);
  expect(screen.queryByRole('button', { name: 'Approve application' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Revoke access' })).toBeTruthy();
});

it('provides an honest empty inventory without creating a connection', () => {
  render(<ConnectedApplicationsList applications={[]} owner="owner@test" />);
  expect(screen.getByText('No connected applications')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /approve|revoke/i })).toBeNull();
});
