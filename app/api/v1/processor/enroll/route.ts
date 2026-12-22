import { redeemProcessorSetup } from '@/processing/server-devices';
import { getProcessingSettings } from '@/processing/settings';

export const runtime = 'nodejs';
export const maxDuration = 30;
export async function POST(request: Request) {
  const headers = { 'Cache-Control': 'no-store' };
  try {
    if (!request.body) return Response.json({ error: 'Setup code required.' }, { status: 400, headers });
    let text = '', bytes = 0;
    const decoder = new TextDecoder();
    const reader = request.body.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 1024) { await reader.cancel(); return Response.json({ error: 'Request too large.' }, { status: 413, headers }); }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const data = JSON.parse(text);
    if (!data || typeof data.code !== 'string' || typeof data.credential !== 'string' || typeof data.instance !== 'string') return Response.json({ error: 'Invalid setup request.' }, { status: 400, headers });
    if (!(await getProcessingSettings()).videoProcessingEnabled) return Response.json({ error: 'Video processing is disabled.' }, { status: 409, headers });
    const device = await redeemProcessorSetup(data.code, data.credential, data.instance);
    return Response.json(device ?? { error: 'Setup command expired or already used.' }, { status: device ? 200 : 401, headers });
  } catch (error) { return Response.json({ error: error instanceof SyntaxError ? 'Invalid setup request.' : 'Worker setup is unavailable. Try again.' }, { status: error instanceof SyntaxError ? 400 : 503, headers }); }
}
