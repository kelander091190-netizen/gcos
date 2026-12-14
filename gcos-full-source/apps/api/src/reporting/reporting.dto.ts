import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsISO8601,
  IsIn,
  IsOptional,
  Matches,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { REPORT_CURRENCIES } from './reporting.types';

/** Strict UTC instant: from/to are half-open, i.e. [from, to). */
const UTC_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

@ValidatorConstraint({ name: 'reportUtcRange', async: false })
export class ReportUtcRangeConstraint implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    const dto = args.object as ReportQueryDto;
    if (!UTC_INSTANT.test(dto.from ?? '') || !UTC_INSTANT.test(dto.to ?? '')) return true;
    const from = Date.parse(dto.from!);
    const to = Date.parse(dto.to!);
    return Number.isFinite(from) && Number.isFinite(to) && from < to;
  }

  defaultMessage(): string {
    return 'from must be a UTC instant strictly before to';
  }
}

/**
 * Shared query contract for merchant/platform report overviews.
 *
 * The global ValidationPipe runs with `whitelist: true,
 * forbidNonWhitelisted: true`: any tenant_id / scope / actor field supplied by
 * a client is rejected before the handler. Tenant is derived only from
 * SessionGuard; platform scope is derived only from the platform cookie.
 */
export class ReportQueryDto {
  @ApiPropertyOptional({
    description: 'UTC 起始时刻（含），ISO-8601 Z',
    example: '2026-12-01T00:00:00Z',
  })
  @IsISO8601({ strict: true })
  @Matches(UTC_INSTANT, { message: 'from must be a UTC ISO-8601 instant ending in Z' })
  from!: string;

  @ApiPropertyOptional({
    description: 'UTC 结束时刻（不含），ISO-8601 Z',
    example: '2026-12-08T00:00:00Z',
  })
  @IsISO8601({ strict: true })
  @Matches(UTC_INSTANT, { message: 'to must be a UTC ISO-8601 instant ending in Z' })
  @Validate(ReportUtcRangeConstraint)
  to!: string;

  @ApiPropertyOptional({
    description: '可选币种白名单；省略时按币种分组返回全部',
    enum: REPORT_CURRENCIES,
  })
  @IsOptional()
  @IsIn(REPORT_CURRENCIES, { message: 'currency must be one of USD/CNY/EUR' })
  currency?: string;
}
