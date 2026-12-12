import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentsService } from './payments.service.js';

const RECONCILIATION_INTERVAL_MS = 60_000;

@Injectable()
export class PaymentsReconciliationService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PaymentsReconciliationService.name);
  private intervalHandle: NodeJS.Timeout | null = null;
  private isRunning = false;

  constructor(
    private readonly configService: ConfigService,
    private readonly paymentsService: PaymentsService,
  ) {}

  onModuleInit(): void {
    if (this.configService.get<string>('nodeEnv') === 'test') {
      return;
    }
    this.intervalHandle = setInterval(() => {
      void this.runCycleSafely();
    }, RECONCILIATION_INTERVAL_MS);
    this.intervalHandle.unref();
  }

  onModuleDestroy(): void {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
  }

  async runCycleSafely(): Promise<void> {
    if (this.isRunning) {
      return;
    }
    this.isRunning = true;
    try {
      await this.paymentsService.runReconciliationPass();
    } catch (error) {
      const name = error instanceof Error ? error.name : 'UnknownError';
      this.logger.warn(`Payment reconciliation cycle error (${name})`);
    } finally {
      this.isRunning = false;
    }
  }
}
