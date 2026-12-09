import {
  registerDecorator,
  type ValidationArguments,
  type ValidationOptions,
} from 'class-validator';

export function IsUtf8ByteLength(
  minBytes: number,
  maxBytes: number,
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isUtf8ByteLength',
      target: object.constructor,
      propertyName: String(propertyName),
      constraints: [minBytes, maxBytes],
      options: validationOptions,
      validator: {
        validate(value: unknown, args: ValidationArguments): boolean {
          if (typeof value !== 'string') {
            return false;
          }
          const [min, max] = args.constraints as [number, number];
          const byteLength = Buffer.byteLength(value, 'utf8');
          return byteLength >= min && byteLength <= max;
        },
        defaultMessage(args: ValidationArguments): string {
          const [min, max] = args.constraints as [number, number];
          return `${args.property} must be between ${min} and ${max} UTF-8 bytes`;
        },
      },
    });
  };
}
