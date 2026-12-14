import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MaxLength, MinLength, Matches } from 'class-validator';

/** Store fields the merchant may edit. tenant_id is NEVER accepted from client. */
export class CreateStoreDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(40)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'slug must be lowercase ASCII letters/digits with single hyphens',
  })
  slug!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  // Logo is a private object key in batch 2. For batch 1 we accept a validated
  // reference string (no arbitrary javascript:/data: URLs) — bytes come later.
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(/^(https?:\/\/|s3:\/\/|minio:\/\/|\/objects\/)?[^\s]*$/, {
    message: 'logoRef has an unsupported format',
  })
  logoRef?: string;

  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;
}

export class UpdateStoreDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(40)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'slug must be lowercase ASCII letters/digits with single hyphens',
  })
  slug?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(/^(https?:\/\/|s3:\/\/|minio:\/\/|\/objects\/)?[^\s]*$/, {
    message: 'logoRef has an unsupported format',
  })
  logoRef?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;
}

export interface StoreView {
  id: string;
  tenant_id: string;
  name: string;
  slug: string;
  logo_ref: string | null;
  description: string | null;
  is_public: boolean;
  created_at: string;
  updated_at: string;
}
