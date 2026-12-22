import { isPublicProcessorInstallerPath } from './site-access-routes';
it('allows only generic setup files through private-page authentication', () => {
  for (const file of ['processor.ps1', 'processor.sh', 'processor-bootstrap.mjs', 'processor-supervisor.mjs', 'processor-runtime.json']) expect(isPublicProcessorInstallerPath('/install/' + file)).toBe(true);
  for (const path of ['/install/config.json', '/install/.env', '/install/processor.ps1/extra', '/install/../private/config.json', '/profile', '/admin/workers']) expect(isPublicProcessorInstallerPath(path)).toBe(false);
});
