import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { CMS_STATUSES } from './cms-content.service';

export class CmsQueryDto {
  @IsOptional()
  @IsString()
  @Matches(/^[a-z][a-z0-9-]{2,63}$/)
  key?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z]{2}(?:-[A-Z]{2})?$/)
  locale?: string;

  @IsOptional()
  @IsIn([...CMS_STATUSES])
  status?: string;
}

export class CmsResolveQueryDto {
  @IsString()
  @Matches(/^[a-z]{2}(?:-[A-Z]{2})?$/)
  locale!: string;
}

export class CmsUpsertDto {
  @IsString()
  @Matches(/^[a-z][a-z0-9-]{2,63}$/)
  key!: string;

  @IsString()
  @Matches(/^[a-z]{2}(?:-[A-Z]{2})?$/)
  locale!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  title!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(8000)
  body!: string;
}

export class CmsPublishDto {
  @IsString()
  @Matches(/^[a-z]{2}(?:-[A-Z]{2})?$/)
  locale!: string;
}
