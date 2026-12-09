import { IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';
import { AppException } from '../errors/app.exception.js';
import { ErrorCode } from '../errors/error-codes.js';
import { Trim, TrimToNull } from '../transformers/string.transformers.js';
import { createAppValidationPipe } from './app-validation.pipe.js';

class SampleDto {
  @Trim()
  @IsString()
  @MinLength(2)
  title!: string;

  @TrimToNull()
  @IsOptional()
  @IsString()
  subtitle?: string | null;

  @IsInt()
  @Min(1)
  quantity!: number;
}

describe('createAppValidationPipe', () => {
  const pipe = createAppValidationPipe();

  it('rejects unknown fields and formats field errors under details.fields', async () => {
    let caught: unknown;
    try {
      await pipe.transform(
        { title: 'Event', quantity: 0, extraField: 'forbidden' },
        { type: 'body', metatype: SampleDto },
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AppException);
    const appEx = caught as AppException;
    expect(appEx.getStatus()).toBe(400);
    expect(appEx.errorCode).toBe(ErrorCode.VALIDATION_FAILED);
    expect(appEx.details).toHaveProperty('fields');
    const fields = appEx.details?.fields as Record<string, string[]>;
    expect(fields).toHaveProperty('extraField');
    expect(fields).toHaveProperty('quantity');
  });

  it('trims whitespace and converts empty optional strings to null before validation', async () => {
    const transformed = (await pipe.transform(
      { title: '  Tech Summit  ', subtitle: '   ', quantity: 2 },
      { type: 'body', metatype: SampleDto },
    )) as SampleDto;

    expect(transformed.title).toBe('Tech Summit');
    expect(transformed.subtitle).toBeNull();
    expect(transformed.quantity).toBe(2);
  });
});
