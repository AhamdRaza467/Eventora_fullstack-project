import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { PaymentStatus } from '../../orders/orders.enums.js';
import { PaymentProviderCode } from '../payments.enums.js';

@Entity({ name: 'payments' })
export class PaymentEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId!: string;

  @Column({ type: 'varchar', length: 10 })
  provider!: PaymentProviderCode;

  @Column({ name: 'merchant_ref', type: 'varchar', length: 64 })
  merchantRef!: string;

  @Column({ name: 'provider_ref', type: 'varchar', length: 100, nullable: true })
  providerRef!: string | null;

  @Column({ name: 'amount_paisa', type: 'integer' })
  amountPaisa!: number;

  @Column({ type: 'varchar', length: 3, default: 'PKR' })
  currency!: string;

  @Column({ type: 'varchar', length: 12, default: PaymentStatus.INITIATED })
  status!: PaymentStatus;

  @Column({ name: 'provider_paid_at', type: 'timestamptz', nullable: true })
  providerPaidAt!: Date | null;

  @Column({ name: 'verified_at', type: 'timestamptz', nullable: true })
  verifiedAt!: Date | null;

  @Column({ name: 'last_checked_at', type: 'timestamptz', nullable: true })
  lastCheckedAt!: Date | null;

  @Column({ name: 'provider_message', type: 'varchar', length: 255, nullable: true })
  providerMessage!: string | null;

  @Column({ name: 'last_provider_payload', type: 'jsonb', nullable: true })
  lastProviderPayload!: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
