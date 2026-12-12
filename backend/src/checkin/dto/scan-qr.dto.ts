import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsUUID, MaxLength } from 'class-validator';

export class ScanQrDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  eventId!: string;

  @ApiProperty({
    maxLength: 512,
    example: '550e8400-e29b-41d4-a716-446655440000.signature',
  })
  @IsString()
  @MaxLength(512)
  qrValue!: string;
}
