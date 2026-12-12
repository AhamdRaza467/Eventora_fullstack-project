import { type ConfigService } from '@nestjs/config';
import { PaymentsReconciliationService } from './payments-reconciliation.service.js';
import { type PaymentsService } from './payments.service.js';

describe('PaymentsReconciliationService', () => {
  it('skips overlapping reconciliation runs while an earlier pass is active and recovers cleanly', async () => {
    let resolvePass!: () => void;
    const firstPassPromise = new Promise<void>((resolve) => {
      resolvePass = resolve;
    });

    const paymentsService = {
      runReconciliationPass: vi
        .fn()
        .mockReturnValueOnce(firstPassPromise)
        .mockRejectedValueOnce(new Error('Transient failure'))
        .mockResolvedValueOnce(undefined),
    };
    const configService = {
      get: vi.fn().mockReturnValue('test'),
    };

    const service = new PaymentsReconciliationService(
      configService as unknown as ConfigService,
      paymentsService as unknown as PaymentsService,
    );

    const p1 = service.runCycleSafely();
    const p2 = service.runCycleSafely(); // overlapping — must skip
    expect(paymentsService.runReconciliationPass).toHaveBeenCalledTimes(1);

    resolvePass();
    await Promise.all([p1, p2]);

    await service.runCycleSafely(); // transient error swallowed cleanly
    await service.runCycleSafely(); // next cycle runs normally
    expect(paymentsService.runReconciliationPass).toHaveBeenCalledTimes(3);
  });

  it('registers 60-second timer outside test environment and clears it on destroy', () => {
    const setIntervalSpy = vi
      .spyOn(globalThis, 'setInterval')
      .mockReturnValue({ unref: vi.fn() } as unknown as NodeJS.Timeout);
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');

    const service = new PaymentsReconciliationService(
      { get: vi.fn().mockReturnValue('development') } as unknown as ConfigService,
      { runReconciliationPass: vi.fn() } as unknown as PaymentsService,
    );

    service.onModuleInit();
    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 60_000);

    service.onModuleDestroy();
    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);

    setIntervalSpy.mockRestore();
    clearIntervalSpy.mockRestore();
  });
});
