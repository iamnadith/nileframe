'use server';
import { workerAdministrator, managedPanelOrigin } from './github/security';
import { getProcessingTransport, supportsProcessorDevices } from './transport';
import { createProcessorSetup, processorSetupStatus } from './server-devices';

export async function createProcessorSetupAction(name: string) {
  const owner = await workerAdministrator();
  const transport = await getProcessingTransport();
  if (!transport.settings.videoProcessingEnabled) return { error: 'Enable the backend processor first.' };
  if (!transport.ready) return { error: 'Complete storage and worker settings first.' };
  if (!await supportsProcessorDevices(transport, true)) return { error: 'Update the connected orchestrator to support scoped processors.' };
  const panel = await managedPanelOrigin();
  return { ...await createProcessorSetup(owner, name), panel };
}

export async function processorSetupStatusAction(code: string) {
  return processorSetupStatus(await workerAdministrator(), code);
}
