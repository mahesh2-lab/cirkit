import { afterEach, expect, it, vi } from 'vitest';
import { McuWorkerClient } from '../../workers/McuWorkerClient';
import { workerBackendRegistry } from '../../workers/WorkerBackendRegistry';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('terminates a silent worker and rejects the pending slice', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('Worker', function () {});
  const worker = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    postMessage: vi.fn((request: { type: string; requestId: number }) => {
      if (request.type === 'init') worker.onmessage?.({ data: { type: 'ack', requestId: request.requestId } });
    }),
    terminate: vi.fn(),
  };
  vi.spyOn(workerBackendRegistry, 'getWorkerLauncher').mockReturnValue(() => worker as unknown as Worker);
  const client = new McuWorkerClient('esp32-devkit-v1');
  try {
    await client.init();
    const pending = client.stepSlice({ cycles: 100, pinVoltages: {}, connectedPins: {}, vcc: 3.3 });
    const rejection = expect(pending).rejects.toThrow(/timed out during stepSlice/);
    await vi.advanceTimersByTimeAsync(15_000);
    await rejection;
    expect(client.isHealthy()).toBe(false);
    expect(worker.terminate).toHaveBeenCalledOnce();
  } finally {
    client.dispose();
  }
});
