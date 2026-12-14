import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import type { IncidentSeverity, IncidentState } from './incident';

export const INCIDENT_STATE_VALUES = [
  'DETECTED',
  'ACKNOWLEDGED',
  'INVESTIGATING',
  'MITIGATING',
  'RESOLVED',
  'POSTMORTEM',
  'CLOSED',
] as const;

export class CreateIncidentDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  @Matches(/\S/, { message: 'title must not be blank' })
  title!: string;

  @IsEnum(['SEV1', 'SEV2', 'SEV3', 'SEV4'])
  severity!: IncidentSeverity;

  @ApiPropertyOptional({ description: 'Detection instant (defaults to server now)' })
  @IsOptional()
  @IsISO8601()
  detectedAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

export class TransitionIncidentDto {
  @IsEnum(INCIDENT_STATE_VALUES)
  to!: IncidentState;

  @IsString()
  @MinLength(2)
  @MaxLength(200)
  @Matches(/\S/, { message: 'reason must not be blank' })
  reason!: string;

  @ApiPropertyOptional({ description: 'Transition instant (defaults to server now)' })
  @IsOptional()
  @IsISO8601()
  at?: string;
}
