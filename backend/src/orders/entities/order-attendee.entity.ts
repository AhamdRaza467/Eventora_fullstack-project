import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'order_attendees' })
export class OrderAttendeeEntity {
  @PrimaryColumn({ name: 'order_item_id', type: 'uuid' })
  orderItemId!: string;

  @PrimaryColumn({ name: 'seq_no', type: 'smallint' })
  seqNo!: number;

  @Column({ name: 'attendee_name', type: 'varchar', length: 100 })
  attendeeName!: string;
}
