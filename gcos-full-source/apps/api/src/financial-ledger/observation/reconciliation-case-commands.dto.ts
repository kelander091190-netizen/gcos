import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class OrderObservationDto {
  @IsString() @MaxLength(64) orderId!: string;
  @IsInt() amountMinor!: number;
  @IsString() @Matches(/^[A-Z]{3}$/) currency!: string;
  @IsString() @MaxLength(64) state!: string;
}

export class PaymentObservationDto {
  @IsString() @MaxLength(64) paymentId!: string;
  @IsString() @MaxLength(64) orderId!: string;
  @IsInt() amountMinor!: number;
  @IsString() @Matches(/^[A-Z]{3}$/) currency!: string;
  @IsString() @MaxLength(64) state!: string;
}

export class LedgerObservationDto {
  @IsString() @MaxLength(64) ledgerId!: string;
  @IsString() @MaxLength(64) orderId!: string;
  @IsInt() amountMinor!: number;
  @IsString() @Matches(/^[A-Z]{3}$/) currency!: string;
  @IsIn(['DEBIT', 'CREDIT']) direction!: 'DEBIT' | 'CREDIT';
}

/** FIN-003: three-way observation facts. tenantId is an explicit platform scope. */
export class OpenReconciliationCaseDto {
  @IsOptional()
  @IsString()
  @Matches(/^[0-9A-HJKMNP-TV-Z]{26}$/)
  tenantId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  sourceEventId?: string;

  @IsObject()
  @ValidateNested()
  @Type(() => OrderObservationDto)
  order!: OrderObservationDto;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PaymentObservationDto)
  payments!: PaymentObservationDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LedgerObservationDto)
  ledger!: LedgerObservationDto[];

  @IsArray()
  @IsString({ each: true })
  @MaxLength(128, { each: true })
  evidenceRefs!: string[];
}

/** FIN-006: human escalation decision. */
export class EscalateReconciliationCaseDto {
  @IsIn(['CLAIM', 'ESCALATE', 'RESOLVE', 'REJECT'])
  action!: 'CLAIM' | 'ESCALATE' | 'RESOLVE' | 'REJECT';

  @IsString()
  @MinLength(3)
  @MaxLength(256)
  reason!: string;
}
