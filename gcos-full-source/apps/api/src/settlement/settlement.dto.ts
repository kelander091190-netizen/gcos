import { IsString, MaxLength, MinLength, Matches } from 'class-validator';

/**
 * Application request. The global ValidationPipe runs with
 * whitelist + forbidNonWhitelisted, so a client cannot inject a tenant field:
 * ownership is derived only from the server session.
 */
export class CreateSettlementApplicationDto {
  @IsString()
  @MinLength(6)
  @MaxLength(64)
  orderNo!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MinLength(26)
  @MaxLength(128)
  @Matches(/^[A-Za-z0-9._:-]+$/, { message: 'idempotencyKey has an unsupported format' })
  idempotencyKey!: string;
}
