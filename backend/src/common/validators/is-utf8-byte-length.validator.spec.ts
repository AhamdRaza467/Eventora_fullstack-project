import { validate } from 'class-validator';
import { IsUtf8ByteLength } from './is-utf8-byte-length.validator.js';

class PasswordSampleDto {
  @IsUtf8ByteLength(8, 72)
  password!: string;
}

describe('IsUtf8ByteLength', () => {
  async function validatePassword(value: unknown) {
    const dto = new PasswordSampleDto();
    dto.password = value as string;
    return validate(dto);
  }

  it('accepts passwords within 8..72 UTF-8 bytes', async () => {
    expect(await validatePassword('12345678')).toHaveLength(0);
    expect(await validatePassword('a'.repeat(72))).toHaveLength(0);
    // 18 x 4-byte emojis = 72 bytes
    expect(await validatePassword('🔐'.repeat(18))).toHaveLength(0);
  });

  it('rejects passwords below 8 bytes, above 72 UTF-8 bytes, or non-strings', async () => {
    expect(await validatePassword('1234567')).not.toHaveLength(0);
    expect(await validatePassword('a'.repeat(73))).not.toHaveLength(0);
    // 19 x 4-byte emojis = 38 UTF-16 chars, 76 UTF-8 bytes -> must reject!
    expect(await validatePassword('🔐'.repeat(19))).not.toHaveLength(0);
    // 2 x 4-byte? 7 bytes ('a' + '🔐' + 'é' = 1 + 4 + 2 = 7 bytes) -> reject
    expect(await validatePassword('a🔐é')).not.toHaveLength(0);
    expect(await validatePassword(12345678)).not.toHaveLength(0);
  });
});
