import { HttpStatus, ValidationPipe, type ValidationError } from '@nestjs/common';
import { AppException } from '../errors/app.exception.js';
import { ErrorCode } from '../errors/error-codes.js';

function collectFieldErrors(
  errors: ValidationError[],
  parentPath = '',
  fields: Record<string, string[]> = {},
): Record<string, string[]> {
  for (const err of errors) {
    const path = parentPath ? `${parentPath}.${err.property}` : err.property;
    if (err.constraints) {
      const messages = Object.values(err.constraints);
      if (messages.length > 0) {
        fields[path] = [...(fields[path] ?? []), ...messages];
      }
    }
    if (err.children && err.children.length > 0) {
      collectFieldErrors(err.children, path, fields);
    }
  }
  return fields;
}

export function createAppValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    exceptionFactory: (errors: ValidationError[]) => {
      const fields = collectFieldErrors(errors);
      return new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        'Validation failed.',
        { fields },
      );
    },
  });
}
