import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity({ name: 'ticket_types' })
export class TicketTypeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'event_id', type: 'uuid' })
  eventId!: string;

  @Column({ type: 'varchar', length: 80 })
  name!: string;

  @Column({ name: 'price_paisa', type: 'integer' })
  pricePaisa!: number;

  @Column({ type: 'integer' })
  quantity!: number;

  @Column({ type: 'integer', default: 0 })
  sold!: number;

  @Column({ name: 'sales_start_at', type: 'timestamptz', nullable: true })
  salesStartAt!: Date | null;

  @Column({ name: 'sales_end_at', type: 'timestamptz', nullable: true })
  salesEndAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
