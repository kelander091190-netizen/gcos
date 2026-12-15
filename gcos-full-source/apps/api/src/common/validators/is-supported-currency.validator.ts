import { ValidationArguments, ValidationOptions, registerDecorator } from 'class-validator';
import { isSupportedCurrency } from '@gcos/shared';

/**
 * Validates that a property is an EXPLICITLY listed ISO-4217 currency code.
 *
 * Fail-closed:
 *  - a non-string value is always rejected (number / null / object / undefined);
 *  - a string is accepted ONLY when it is `.trim()`-free `^[A-Z]{3}$` AND is an
 *    own property of the shared ISO-4217 table (so 'ABC', 'BTC', 'XXX', 'XTS'
 *    and lowercase 'usd' are all rejected).
 *
 * The single source of truth is `isSupportedCurrency` from `@gcos/shared`, so
 * the write-side guard and the read-side presentation contract can never drift.
 */
export function IsSupportedCurrency(validationOptions?: ValidationOptions): PropertyDecorator {
  return function (object: object, propertyName: string | symbol): void {
    registerDecorator({
      name: 'isSupportedCurrency',
      target: object.constructor,
      propertyName: propertyName as string,
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          return isSupportedCurrency(value);
        },
        defaultMessage(args: ValidationArguments): string {
          return `${args.property} must be a supported ISO-4217 currency code`;
        },
      },
    });
  };
}
