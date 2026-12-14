import { IsInt, IsString, MaxLength, Min } from 'class-validator';

/** Merchant-initiated refund request; tenant and buyer are server-derived. */
export class MerchantRefundRequestDto {
  @IsString()
  @MaxLength(64)
  orderNo!: string;

  @IsInt()
  @Min(1)
  amountMinor!: number;

  @IsString()
  @MaxLength(256)
  reason!: string;
}
