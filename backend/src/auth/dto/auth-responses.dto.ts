import { ApiProperty } from '@nestjs/swagger';
import { UserSummaryDto } from '../../users/dto/user-summary.dto.js';
import { UserStatus } from '../../users/users.enums.js';

export class RegisterResponseDto {
  @ApiProperty({ example: 'ahmad@example.com' })
  email!: string;

  @ApiProperty({ enum: [UserStatus.PENDING_VERIFICATION], example: UserStatus.PENDING_VERIFICATION })
  status!: UserStatus;

  @ApiProperty({ example: 'Check your email for the verification code.' })
  message!: string;
}

export class VerifyEmailResponseDto {
  @ApiProperty({ example: true })
  verified!: boolean;
}

export class GenericActionResponseDto {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ example: 'If the account exists, a recovery code has been sent.' })
  message!: string;
}

export class RefreshResponseDto {
  @ApiProperty()
  accessToken!: string;

  @ApiProperty({ example: 'Bearer' })
  tokenType!: 'Bearer';

  @ApiProperty({ example: 900 })
  expiresIn!: number;
}

export class LoginResponseDto extends RefreshResponseDto {
  @ApiProperty({ type: UserSummaryDto })
  user!: UserSummaryDto;
}

export class LogoutResponseDto {
  @ApiProperty({ example: true })
  success!: boolean;
}

export class ResetPasswordResponseDto {
  @ApiProperty({ example: true })
  passwordReset!: boolean;
}
