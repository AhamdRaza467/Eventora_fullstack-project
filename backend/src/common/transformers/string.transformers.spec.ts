import { plainToInstance } from 'class-transformer';
import { IsOptional, IsString } from 'class-validator';
import { Trim, TrimLowerCase, TrimToNull } from './string.transformers.js';

class TransformSampleDto {
  @Trim()
  @IsString()
  name!: string;

  @TrimLowerCase()
  @IsString()
  email!: string;

  @TrimToNull()
  @IsOptional()
  @IsString()
  rollNumber?: string | null;
}

describe('String transformers', () => {
  it('trims strings, normalizes lowercase, and converts empty optional strings to null', () => {
    const dto = plainToInstance(TransformSampleDto, {
      name: '  Ahmad Khan  ',
      email: '  Ahmad.Khan@EXAMPLE.COM ',
      rollNumber: '   ',
    });

    expect(dto.name).toBe('Ahmad Khan');
    expect(dto.email).toBe('ahmad.khan@example.com');
    expect(dto.rollNumber).toBeNull();
  });

  it('keeps non-empty optional strings trimmed and preserves undefined', () => {
    const withVal = plainToInstance(TransformSampleDto, {
      name: 'Sara',
      email: 'sara@example.com',
      rollNumber: '  BCS-101  ',
    });
    expect(withVal.rollNumber).toBe('BCS-101');

    const omitted = plainToInstance(TransformSampleDto, {
      name: 'Sara',
      email: 'sara@example.com',
    });
    expect(omitted.rollNumber).toBeUndefined();
  });
});
