import { applyDecorators } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  ASSET_SOURCE_TYPES,
  ASSET_STATUSES,
  ATTRIBUTION_MODELS,
  CAMPAIGN_STATUSES,
  CHANNEL_STATUSES,
  DISTRIBUTION_STATUSES,
  INSIGHT_SEVERITIES,
  INSIGHT_STATUSES,
  LEAD_CONSENT_STATUSES,
  LEAD_RETENTION_MAX_DAYS,
  LEAD_RETENTION_MIN_DAYS,
  LEAD_STATUSES,
  MANUAL_LEAD_ACTIVITY_TYPES,
  MAX_ATTEMPTS_LIMIT,
  MAX_BATCH_DISTRIBUTIONS,
  MAX_CAPTION_LENGTH,
  MAX_PAGE_SIZE,
  MEDIA_ID_PATTERN,
  PROVIDER_CODE_RE,
  type AttributionModel,
  type CampaignStatus,
  type InsightSeverity,
  type InsightStatus,
  type LeadConsentStatus,
  type ManualLeadActivityType,
} from './media.constants';
import { SAFE_DESTINATION_PATH_RE } from './media.logic';

/**
 * Media request DTOs. Validated by the global ValidationPipe
 * ({ whitelist: true, transform: true, forbidNonWhitelisted: true }), so ANY
 * unknown field (tenant_id, merchant_id, status, role ...) is rejected with 400
 * VALIDATION_ERROR before a handler runs. The tenant / merchant / actor are
 * NEVER accepted from the client: they come from the session (SessionGuard).
 */

/** Same Crockford base32 ULID shape used by @gcos/shared isUlid. */
const ULID_SRC = MEDIA_ID_PATTERN;
const ULID_MSG = '$property must be a 26-character Crockford ULID';

/** Optional, non-nullable: skipped only when the property is `undefined`. */
function OptionalNonNull(): PropertyDecorator {
  return applyDecorators(ValidateIf((_object: unknown, value: unknown) => value !== undefined));
}

/** Optional, nullable (explicit null clears the value / treated as absent). */
function OptionalNullable(): PropertyDecorator {
  return applyDecorators(
    ValidateIf((_object: unknown, value: unknown) => value !== undefined && value !== null),
  );
}

// Control-character ranges below are intentional input-validation rules.
// eslint-disable-next-line no-control-regex
const PRINTABLE_1_120 = /^[^\u0000-\u001f\u007f]{1,120}$/u;
// eslint-disable-next-line no-control-regex
const PRINTABLE_1_200 = /^[^\u0000-\u001f\u007f]{1,200}$/u;
// eslint-disable-next-line no-control-regex
const PRINTABLE_1_2000 = /^[^\u0000-\u001f\u007f]{1,2000}$/u;
const TAG_RE = /^[\p{L}\p{N}_:.-]{1,40}$/u;
const SCOPE_RE = /^[a-z0-9:_]{1,60}$/;
const EXTERNAL_REF_RE = /^[A-Za-z0-9._:-]{1,120}$/;
const CONTENT_TYPE_RE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,62}\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,62}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const ORDER_NO_RE = /^GC-[0-9]{8}-[A-Z0-9]{8}$/;
const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Re-exported single source of truth (see media.logic.ts isSafeDestinationPath). */
const DESTINATION_PATH_RE = SAFE_DESTINATION_PATH_RE;
const VISITOR_REF_RE = /^[A-Za-z0-9._:-]{1,80}$/;
const TRACKING_SLUG_RE = /^[0-9a-z]{10}$/;
const PHONE_RE = /^\+?[0-9][0-9 ()-]{4,24}$/;
const PHONE_MSG = 'contact_phone must be 5-25 digits with optional leading + and separators ( ) - space';
const IDEM_RE = /^[A-Za-z0-9._:-]{8,128}$/;
const IDEM_MSG = 'idempotency_key must be 8-128 characters of [A-Za-z0-9._:-]';

/* ========================================================================== */
/* Shared pagination                                                          */
/* ========================================================================== */

export class PageQueryDto {
  @OptionalNonNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page?: number;

  @OptionalNonNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  page_size?: number;
}

class PagedQueryDto extends PageQueryDto {}

/* ========================================================================== */
/* Channels                                                                   */
/* ========================================================================== */

export class ListChannelsQueryDto extends PagedQueryDto {
  @OptionalNonNull()
  @IsIn(CHANNEL_STATUSES)
  status?: string;

  @OptionalNonNull()
  @IsString()
  @Matches(PROVIDER_CODE_RE, { message: 'provider_code has an invalid format' })
  provider_code?: string;
}

export class BindChannelDto {
  @IsString()
  @Matches(PROVIDER_CODE_RE, { message: 'provider_code has an invalid format' })
  provider_code!: string;

  @IsString()
  @Length(1, 80)
  @Matches(PRINTABLE_1_120, { message: 'display_name contains unsupported characters' })
  display_name!: string;

  @OptionalNonNull()
  @IsString()
  @Matches(EXTERNAL_REF_RE, {
    message: 'external_account_ref must be 1-120 characters of [A-Za-z0-9._:-]',
  })
  external_account_ref?: string;

  @OptionalNonNull()
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(SCOPE_RE, { each: true, message: 'each granted scope must match [a-z0-9:_]{1,60}' })
  granted_scopes?: string[];
}

/* ========================================================================== */
/* Assets                                                                     */
/* ========================================================================== */

export class ImportAssetDto {
  @IsString()
  @Length(1, 120)
  @Matches(PRINTABLE_1_200, { message: 'title contains unsupported characters' })
  title!: string;

  @OptionalNullable()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @OptionalNullable()
  @IsString()
  @Length(1, 60)
  @Matches(PRINTABLE_1_120, { message: 'category contains unsupported characters' })
  category?: string | null;

  @OptionalNonNull()
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(TAG_RE, { each: true, message: 'each tag must be 1-40 letters, digits or _-:.' })
  tags?: string[];

  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `file_id: ${ULID_MSG}` })
  file_id!: string;

  @IsString()
  @Matches(PRINTABLE_1_200, { message: 'file_name must be 1-200 printable characters' })
  file_name!: string;

  @IsString()
  @Matches(CONTENT_TYPE_RE, { message: 'content_type must be a lowercase MIME type' })
  content_type!: string;

  @IsInt()
  @Min(0)
  @Max(5368709120)
  size_bytes!: number;

  @OptionalNonNull()
  @IsString()
  @Matches(SHA256_RE, { message: 'sha256 must be 64 lowercase hex characters' })
  sha256?: string;

  @OptionalNonNull()
  @IsIn(ASSET_SOURCE_TYPES)
  source_type?: string;
}

export class UpdateAssetDto {
  @OptionalNonNull()
  @IsString()
  @Length(1, 120)
  @Matches(PRINTABLE_1_200, { message: 'title contains unsupported characters' })
  title?: string;

  @OptionalNullable()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @OptionalNullable()
  @IsString()
  @Length(1, 60)
  @Matches(PRINTABLE_1_120, { message: 'category contains unsupported characters' })
  category?: string | null;

  @OptionalNonNull()
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(TAG_RE, { each: true, message: 'each tag must be 1-40 letters, digits or _-:.' })
  tags?: string[];

  @OptionalNullable()
  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `cover_file_id: ${ULID_MSG}` })
  cover_file_id?: string | null;
}

export class CreateAssetVersionDto {
  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `file_id: ${ULID_MSG}` })
  file_id!: string;

  @IsString()
  @Matches(PRINTABLE_1_200, { message: 'file_name must be 1-200 printable characters' })
  file_name!: string;

  @IsString()
  @Matches(CONTENT_TYPE_RE, { message: 'content_type must be a lowercase MIME type' })
  content_type!: string;

  @IsInt()
  @Min(0)
  @Max(5368709120)
  size_bytes!: number;

  @OptionalNonNull()
  @IsString()
  @Matches(SHA256_RE, { message: 'sha256 must be 64 lowercase hex characters' })
  sha256?: string;
}

export class ReviewAssetDto {
  @IsIn(['APPROVED', 'REJECTED'])
  decision!: 'APPROVED' | 'REJECTED';
}

export class ListAssetsQueryDto extends PagedQueryDto {
  @OptionalNonNull()
  @IsString()
  @Length(1, 80)
  q?: string;

  @OptionalNonNull()
  @IsIn(ASSET_STATUSES)
  status?: string;

  @OptionalNonNull()
  @IsString()
  @Matches(TAG_RE, { message: 'tag must be 1-40 letters, digits or _-:.' })
  tag?: string;
}

/* ========================================================================== */
/* Distributions                                                              */
/* ========================================================================== */

export class CreateDistributionDto {
  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `asset_id: ${ULID_MSG}` })
  asset_id!: string;

  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `channel_account_id: ${ULID_MSG}` })
  channel_account_id!: string;

  @OptionalNullable()
  @IsString()
  @MaxLength(MAX_CAPTION_LENGTH)
  caption?: string | null;

  @OptionalNullable()
  @IsISO8601({ strict: true, strictSeparator: true })
  schedule_at?: string | null;

  /** Alias of schedule_at (taskbook wording). Mutually exclusive with schedule_at. */
  @OptionalNullable()
  @IsISO8601({ strict: true, strictSeparator: true })
  scheduled_at?: string | null;

  @OptionalNonNull()
  @IsString()
  @Matches(IDEM_RE, { message: IDEM_MSG })
  idempotency_key?: string;

  @OptionalNonNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_ATTEMPTS_LIMIT)
  max_attempts?: number;

  @OptionalNonNull()
  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `campaign_id: ${ULID_MSG}` })
  campaign_id?: string;
}

export class BatchDistributionsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BATCH_DISTRIBUTIONS)
  @ValidateNested({ each: true })
  @Type(() => CreateDistributionDto)
  items!: CreateDistributionDto[];
}

/** DRAFT -> QUEUED (full publish preconditions are evaluated at queue time). */
export class QueueDistributionDto {
  @OptionalNonNull()
  @IsString()
  @Length(1, 200)
  @Matches(PRINTABLE_1_200, { message: 'reason contains unsupported characters' })
  reason?: string;
}

/**
 * Manual reconciliation of an UNKNOWN_RESULT distribution.
 * `resolution` mirrors the distribution status vocabulary: SUCCEEDED | FAILED.
 */
export class ReconcileDistributionDto {
  @IsIn(['SUCCEEDED', 'FAILED'])
  resolution!: 'SUCCEEDED' | 'FAILED';

  @OptionalNullable()
  @IsString()
  @Length(1, 120)
  @Matches(/^[A-Za-z0-9._:-]{1,120}$/, {
    message: 'external_id must be 1-120 characters of [A-Za-z0-9._:-]',
  })
  external_id?: string | null;

  @IsString()
  @Length(3, 500)
  // eslint-disable-next-line no-control-regex
  @Matches(/^[^\u0000-\u001f\u007f]{3,500}$/u, { message: 'note contains unsupported characters' })
  note!: string;
}

export class ListDistributionsQueryDto extends PagedQueryDto {
  @OptionalNonNull()
  @IsIn(DISTRIBUTION_STATUSES)
  status?: string;

  @OptionalNonNull()
  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `channel_account_id: ${ULID_MSG}` })
  channel_account_id?: string;

  @OptionalNonNull()
  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `asset_id: ${ULID_MSG}` })
  asset_id?: string;

  @OptionalNonNull()
  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `campaign_id: ${ULID_MSG}` })
  campaign_id?: string;
}

export class DispatchDistributionsDto {
  @OptionalNullable()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number | null;
}

/* ========================================================================== */
/* Analytics                                                                  */
/* ========================================================================== */

export class AnalyticsOverviewQueryDto {
  @OptionalNonNull()
  @Type(() => Number)
  @IsIn([7, 14, 30])
  days?: 7 | 14 | 30;

  @OptionalNonNull()
  @IsISO8601({ strict: true, strictSeparator: true })
  from?: string;

  @OptionalNonNull()
  @IsISO8601({ strict: true, strictSeparator: true })
  to?: string;

  @OptionalNonNull()
  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `channel_account_id: ${ULID_MSG}` })
  channel_account_id?: string;

  @OptionalNonNull()
  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `asset_id: ${ULID_MSG}` })
  asset_id?: string;
}

export class AnalyticsRangeQueryDto {
  @OptionalNonNull()
  @Type(() => Number)
  @IsIn([7, 14, 30])
  days?: 7 | 14 | 30;

  /** Explicit window start (ISO 8601). Mutually exclusive with `to` + `days`. */
  @OptionalNonNull()
  @IsISO8601({ strict: true, strictSeparator: true })
  from?: string;

  /** Explicit window end (ISO 8601). Must be given together with `from`. */
  @OptionalNonNull()
  @IsISO8601({ strict: true, strictSeparator: true })
  to?: string;
}

/** from/to window shared by the Growth funnel + lead-source endpoints. */
export class MediaWindowQueryDto {
  @OptionalNonNull()
  @IsISO8601({ strict: true, strictSeparator: true })
  from?: string;

  @OptionalNonNull()
  @IsISO8601({ strict: true, strictSeparator: true })
  to?: string;

  @OptionalNonNull()
  @Type(() => Number)
  @IsIn([7, 14, 30])
  days?: 7 | 14 | 30;
}

export class RefreshAnalyticsDto {
  @OptionalNonNull()
  @IsString()
  @Matches(DAY_KEY_RE, { message: 'day must be a YYYY-MM-DD UTC calendar day' })
  day?: string;

  @OptionalNonNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  days?: number;
}

/* ========================================================================== */
/* Growth insights                                                            */
/* ========================================================================== */

export class ListInsightsQueryDto extends PagedQueryDto {
  @OptionalNonNull()
  @IsIn(INSIGHT_STATUSES)
  status?: InsightStatus;

  @OptionalNonNull()
  @IsIn(INSIGHT_SEVERITIES)
  severity?: InsightSeverity;

  @OptionalNonNull()
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{2,63}$/, { message: 'rule_code has an invalid format' })
  rule_code?: string;
}

export class InsightActionDto {
  @IsString()
  @Length(1, 2000)
  @Matches(PRINTABLE_1_2000, { message: 'note contains unsupported characters' })
  note!: string;
}

export class InsightDismissDto {
  @OptionalNonNull()
  @IsString()
  @Length(1, 2000)
  @Matches(PRINTABLE_1_2000, { message: 'note contains unsupported characters' })
  note?: string;
}

/* ========================================================================== */
/* Leads                                                                      */
/* ========================================================================== */

export class CreateLeadDto {
  @OptionalNonNull()
  @IsString()
  @Length(1, 80)
  @Matches(PRINTABLE_1_120, { message: 'display_name contains unsupported characters' })
  display_name?: string;

  @OptionalNonNull()
  @IsEmail()
  @MaxLength(254)
  contact_email?: string;

  @OptionalNonNull()
  @IsString()
  @Matches(PHONE_RE, { message: PHONE_MSG })
  contact_phone?: string;

  @IsIn(LEAD_CONSENT_STATUSES)
  consent_status!: LeadConsentStatus;

  @OptionalNonNull()
  @IsString()
  @Length(1, 120)
  @Matches(PRINTABLE_1_120, { message: 'consent_source contains unsupported characters' })
  consent_source?: string;

  @OptionalNonNull()
  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `source_channel_account_id: ${ULID_MSG}` })
  source_channel_account_id?: string;

  @OptionalNonNull()
  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `source_asset_id: ${ULID_MSG}` })
  source_asset_id?: string;

  @OptionalNonNull()
  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `source_campaign_id: ${ULID_MSG}` })
  source_campaign_id?: string;

  @OptionalNonNull()
  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `source_tracking_link_id: ${ULID_MSG}` })
  source_tracking_link_id?: string;
}

export class ListLeadsQueryDto extends PagedQueryDto {
  @OptionalNonNull()
  @IsString()
  @Length(1, 80)
  q?: string;

  @OptionalNonNull()
  @IsIn(LEAD_STATUSES)
  status?: string;

  @OptionalNonNull()
  @IsIn(LEAD_CONSENT_STATUSES)
  consent_status?: string;
}

export class UpdateLeadDto {
  @OptionalNonNull()
  @IsIn(LEAD_STATUSES)
  status?: string;

  @OptionalNullable()
  @IsString()
  @Length(1, 80)
  @Matches(PRINTABLE_1_120, { message: 'assigned_to contains unsupported characters' })
  assigned_to?: string | null;

  @OptionalNonNull()
  @IsString()
  @Length(1, 80)
  @Matches(PRINTABLE_1_120, { message: 'display_name contains unsupported characters' })
  display_name?: string;

  @OptionalNullable()
  @IsString()
  @Matches(ORDER_NO_RE, { message: 'converted_order_no must match GC-YYYYMMDD-XXXXXXXX' })
  converted_order_no?: string | null;
}

export class AddLeadNoteDto {
  @IsString()
  @Length(1, 2000)
  @Matches(PRINTABLE_1_2000, { message: 'note contains unsupported characters' })
  note!: string;
}

export class AddLeadActivityDto {
  @IsIn(MANUAL_LEAD_ACTIVITY_TYPES)
  activity_type!: ManualLeadActivityType;

  @OptionalNonNull()
  @IsString()
  @Length(1, 2000)
  @Matches(PRINTABLE_1_2000, { message: 'note contains unsupported characters' })
  note?: string;

  @OptionalNonNull()
  @IsString()
  @Length(1, 80)
  @Matches(PRINTABLE_1_120, { message: 'assigned_to contains unsupported characters' })
  assigned_to?: string;

  @OptionalNonNull()
  @IsString()
  @Matches(ORDER_NO_RE, { message: 'converted_order_no must match GC-YYYYMMDD-XXXXXXXX' })
  converted_order_no?: string;
}

/* ========================================================================== */
/* Campaigns                                                                  */
/* ========================================================================== */

export class CreateCampaignDto {
  @IsString()
  @Length(1, 120)
  @Matches(PRINTABLE_1_200, { message: 'name contains unsupported characters' })
  name!: string;

  @OptionalNonNull()
  @IsString()
  @Length(1, 500)
  @Matches(PRINTABLE_1_2000, { message: 'objective contains unsupported characters' })
  objective?: string;

  @OptionalNonNull()
  @IsISO8601({ strict: true, strictSeparator: true })
  starts_at?: string;

  @OptionalNonNull()
  @IsISO8601({ strict: true, strictSeparator: true })
  ends_at?: string;
}

export class UpdateCampaignDto {
  @OptionalNonNull()
  @IsString()
  @Length(1, 120)
  @Matches(PRINTABLE_1_200, { message: 'name contains unsupported characters' })
  name?: string;

  @OptionalNullable()
  @IsString()
  @Length(1, 500)
  @Matches(PRINTABLE_1_2000, { message: 'objective contains unsupported characters' })
  objective?: string | null;

  @OptionalNullable()
  @IsISO8601({ strict: true, strictSeparator: true })
  starts_at?: string | null;

  @OptionalNullable()
  @IsISO8601({ strict: true, strictSeparator: true })
  ends_at?: string | null;
}

export class CampaignStatusDto {
  @IsIn(['ACTIVE', 'PAUSED', 'ENDED'])
  status!: Extract<CampaignStatus, 'ACTIVE' | 'PAUSED' | 'ENDED'>;
}

export class ListCampaignsQueryDto extends PagedQueryDto {
  @OptionalNonNull()
  @IsIn(CAMPAIGN_STATUSES)
  status?: string;
}

/* ========================================================================== */
/* Tracking links                                                             */
/* ========================================================================== */

export class CreateTrackingLinkDto {
  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `campaign_id: ${ULID_MSG}` })
  campaign_id!: string;

  @IsString()
  @MaxLength(300)
  @Matches(DESTINATION_PATH_RE, {
    message: 'destination_path must be a site-relative path starting with / (no scheme, no ..)',
  })
  destination_path!: string;

  @OptionalNonNull()
  @IsString()
  @Length(1, 120)
  @Matches(PRINTABLE_1_120, { message: 'utm_source contains unsupported characters' })
  utm_source?: string;

  @OptionalNonNull()
  @IsString()
  @Length(1, 120)
  @Matches(PRINTABLE_1_120, { message: 'utm_medium contains unsupported characters' })
  utm_medium?: string;

  @OptionalNonNull()
  @IsString()
  @Length(1, 120)
  @Matches(PRINTABLE_1_120, { message: 'utm_campaign contains unsupported characters' })
  utm_campaign?: string;

  @OptionalNonNull()
  @IsString()
  @Length(1, 120)
  @Matches(PRINTABLE_1_120, { message: 'utm_content contains unsupported characters' })
  utm_content?: string;

  @OptionalNonNull()
  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `channel_account_id: ${ULID_MSG}` })
  channel_account_id?: string;

  @OptionalNonNull()
  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `asset_id: ${ULID_MSG}` })
  asset_id?: string;

  /** Optional expiry (ISO 8601). NULL / omitted = never expires. */
  @OptionalNullable()
  @IsISO8601({ strict: true, strictSeparator: true })
  expires_at?: string | null;
}

/** PATCH /media/tracking-links/:id — single toggle route (no verb routes). */
export class UpdateTrackingLinkDto {
  @IsBoolean()
  is_active!: boolean;
}

export class ListTrackingLinksQueryDto extends PagedQueryDto {
  @OptionalNonNull()
  @IsString()
  @Matches(new RegExp(`^${ULID_SRC}$`), { message: `campaign_id: ${ULID_MSG}` })
  campaign_id?: string;
}

/* ========================================================================== */
/* Attribution                                                                */
/* ========================================================================== */

export class IngestAttributionDto {
  @IsString()
  @Matches(TRACKING_SLUG_RE, { message: 'slug must be a 10-character lowercase base36 slug' })
  slug!: string;

  @IsString()
  @Matches(VISITOR_REF_RE, {
    message: 'visitor_ref must be 1-80 characters of [A-Za-z0-9._:-]',
  })
  visitor_ref!: string;

  @IsIn(['VISIT', 'CLICK'])
  event_type!: 'VISIT' | 'CLICK';

  /**
   * Optional client-supplied idempotency key. When omitted the server derives a
   * stable key from (slug, event_type, visitor_ref, occurred_at).
   */
  @OptionalNonNull()
  @IsString()
  @Matches(IDEM_RE, { message: IDEM_MSG })
  event_idempotency_key?: string;
}

/* ========================================================================== */
/* Lead retention policy                                                      */
/* ========================================================================== */

export class LeadRetentionPolicyDto {
  @OptionalNullable()
  @Type(() => Number)
  @IsInt()
  @Min(LEAD_RETENTION_MIN_DAYS)
  @Max(LEAD_RETENTION_MAX_DAYS)
  retention_days?: number | null;

  @OptionalNonNull()
  @IsBoolean()
  auto_expire_enabled?: boolean;

  @OptionalNonNull()
  @IsBoolean()
  auto_anonymize_enabled?: boolean;
}

export class ListAttributionOrdersQueryDto extends PagedQueryDto {
  @OptionalNonNull()
  @IsIn(ATTRIBUTION_MODELS)
  model?: AttributionModel;
}

export class ComputeOrderAttributionDto {
  @OptionalNonNull()
  @IsString()
  @Matches(VISITOR_REF_RE, {
    message: 'visitor_ref must be 1-80 characters of [A-Za-z0-9._:-]',
  })
  visitor_ref?: string;
}
