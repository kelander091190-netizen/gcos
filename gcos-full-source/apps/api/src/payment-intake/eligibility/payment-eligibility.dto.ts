import { IsIn, IsString, Matches, MaxLength } from 'class-validator';

/** PAY-003/013: read-only eligibility query. No secret, no provider credential. */
export class PaymentEligibilityQueryDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,64}$/)
  @MaxLength(64)
  providerId!: string;

  @IsIn(['PAYMENT', 'REFUND', 'PAYOUT', 'RECONCILIATION', 'WEBHOOK'])
  capability!: 'PAYMENT' | 'REFUND' | 'PAYOUT' | 'RECONCILIATION' | 'WEBHOOK';
}
