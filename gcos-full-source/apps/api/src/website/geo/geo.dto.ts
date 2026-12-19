import { IsIn, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';
import { SUPPORTED_CURRENCIES, SUPPORTED_LOCALES, SUPPORTED_TIMEZONES } from './geo-localization.service';

export class GeoQueryDto {
  @IsOptional()
  @IsIn([...SUPPORTED_LOCALES])
  locale?: string;

  @IsOptional()
  @IsIn([...SUPPORTED_CURRENCIES])
  currency?: string;
}

export class GeoRegionQueryDto {
  @IsString()
  @Matches(/^[A-Za-z]{2}$/)
  country!: string;
}

export class GeoMoneyDto {
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  amount_minor!: number;

  @IsIn([...SUPPORTED_CURRENCIES])
  currency!: string;

  @IsIn([...SUPPORTED_LOCALES])
  locale!: string;
}

export class GeoFxQueryDto {
  @IsIn([...SUPPORTED_CURRENCIES])
  from!: string;

  @IsIn([...SUPPORTED_CURRENCIES])
  to!: string;
}

export class GeoTimeDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/)
  iso!: string;

  @IsIn([...SUPPORTED_LOCALES])
  locale!: string;

  @IsIn([...SUPPORTED_TIMEZONES])
  timezone!: string;
}
