import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { ServiceOrderEventType } from './fulfillment.types';

export class CreateServiceProfileDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  @Matches(/\S/, { message: 'name must not be blank' })
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;
}

export class CreateServiceOrderDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  orderNo!: string;

  @IsString()
  @MinLength(26)
  @MaxLength(26)
  serviceProfileId!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(160)
  @Matches(/\S/, { message: 'title must not be blank' })
  title!: string;
}

export class RecordServiceEventDto {
  @IsEnum(['CREATED', 'START', 'MARK_DELIVERED', 'COMPLETE', 'BLOCK', 'RAISE_EXCEPTION', 'CANCEL'])
  type!: ServiceOrderEventType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}
