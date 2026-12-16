import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import {
  AddLeadActivityDto,
  AnalyticsOverviewQueryDto,
  BatchDistributionsDto,
  BindChannelDto,
  CampaignStatusDto,
  CreateCampaignDto,
  CreateDistributionDto,
  CreateLeadDto,
  CreateTrackingLinkDto,
  ImportAssetDto,
  IngestAttributionDto,
  InsightActionDto,
  InsightDismissDto,
  ListAssetsQueryDto,
  ListDistributionsQueryDto,
  RefreshAnalyticsDto,
  ReviewAssetDto,
  UpdateAssetDto,
  UpdateLeadDto,
} from './media.dto';

const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

const ULID = (n: number): string => `01J00000000000000000000${String(n).padStart(3, '0')}`;
const ASSET_ID = ULID(101);
const CHANNEL_ID = ULID(102);
const CAMPAIGN_ID = ULID(103);
const FILE_ID = ULID(104);

async function body<T extends object>(payload: Record<string, unknown>, metatype: new () => T): Promise<T> {
  return pipe.transform(payload, { type: 'body', metatype }) as Promise<T>;
}
async function query<T extends object>(payload: Record<string, unknown>, metatype: new () => T): Promise<T> {
  return pipe.transform(payload, { type: 'query', metatype }) as Promise<T>;
}

describe('Media DTO validation — strict whitelist (forbidNonWhitelisted)', () => {
  it('accepts a valid BindChannelDto and rejects forged tenant_id / status', async () => {
    const dto = await body(
      { provider_code: 'mock_social_feed', display_name: 'My feed', external_account_ref: 'acc-1', granted_scopes: ['publish:post'] },
      BindChannelDto,
    );
    expect(dto.provider_code).toBe('mock_social_feed');
    await expect(
      body({ provider_code: 'mock_social_feed', display_name: 'x', tenant_id: ASSET_ID }, BindChannelDto),
    ).rejects.toBeDefined();
    await expect(
      body({ provider_code: 'mock_social_feed', display_name: 'x', status: 'CONNECTED' }, BindChannelDto),
    ).rejects.toBeDefined();
    await expect(
      body({ provider_code: 'Bad Code!', display_name: 'x' }, BindChannelDto),
    ).rejects.toBeDefined();
    await expect(
      body({ provider_code: 'mock_social_feed', display_name: 'x', external_account_ref: 'has space' }, BindChannelDto),
    ).rejects.toBeDefined();
    await expect(
      body({ provider_code: 'mock_social_feed', display_name: 'x', granted_scopes: 'publish' }, BindChannelDto),
    ).rejects.toBeDefined();
  });

  it('accepts a minimal CreateDistributionDto (null caption allowed)', async () => {
    const dto = await body(
      { asset_id: ASSET_ID, channel_account_id: CHANNEL_ID, caption: null },
      CreateDistributionDto,
    );
    expect(dto.asset_id).toBe(ASSET_ID);
    expect(dto.caption).toBeNull();
  });

  it('rejects non-ULID asset_id / channel_account_id and forged status/tenant fields', async () => {
    await expect(
      body({ asset_id: 'not-a-ulid', channel_account_id: CHANNEL_ID }, CreateDistributionDto),
    ).rejects.toBeDefined();
    await expect(
      body({ asset_id: '01J0000000000000000000000I', channel_account_id: CHANNEL_ID }, CreateDistributionDto),
    ).rejects.toBeDefined(); // 'I' is not Crockford
    await expect(
      body({ asset_id: ASSET_ID, channel_account_id: CHANNEL_ID, status: 'SUCCEEDED' }, CreateDistributionDto),
    ).rejects.toBeDefined();
    await expect(
      body({ asset_id: ASSET_ID, channel_account_id: CHANNEL_ID, tenant_id: ASSET_ID }, CreateDistributionDto),
    ).rejects.toBeDefined();
    await expect(
      body({ asset_id: ASSET_ID, channel_account_id: CHANNEL_ID, campaign_id: null }, CreateDistributionDto),
    ).rejects.toBeDefined();
  });

  it('validates max_attempts, caption length, idempotency_key shape and schedule_at format', async () => {
    const base = { asset_id: ASSET_ID, channel_account_id: CHANNEL_ID };
    await expect(body({ ...base, max_attempts: 0 }, CreateDistributionDto)).rejects.toBeDefined();
    await expect(body({ ...base, max_attempts: 11 }, CreateDistributionDto)).rejects.toBeDefined();
    await expect(body({ ...base, max_attempts: '3' }, CreateDistributionDto)).resolves.toBeDefined();
    await expect(body({ ...base, caption: 'x'.repeat(2200) }, CreateDistributionDto)).resolves.toBeDefined();
    await expect(body({ ...base, caption: 'x'.repeat(2201) }, CreateDistributionDto)).rejects.toBeDefined();
    await expect(body({ ...base, idempotency_key: 'short' }, CreateDistributionDto)).rejects.toBeDefined();
    await expect(body({ ...base, idempotency_key: 'bad key with spaces' }, CreateDistributionDto)).rejects.toBeDefined();
    await expect(body({ ...base, idempotency_key: 'order-2026-0001' }, CreateDistributionDto)).resolves.toBeDefined();
    await expect(body({ ...base, schedule_at: 'tomorrow' }, CreateDistributionDto)).rejects.toBeDefined();
    await expect(body({ ...base, schedule_at: '2026-12-20T10:00:00.000Z' }, CreateDistributionDto)).resolves.toBeDefined();
  });

  it('batch validator enforces 1..50 nested items and rejects unknown nested fields', async () => {
    const item = { asset_id: ASSET_ID, channel_account_id: CHANNEL_ID };
    await expect(body({ items: [] }, BatchDistributionsDto)).rejects.toBeDefined();
    await expect(body({ items: Array.from({ length: 51 }, () => item) }, BatchDistributionsDto)).rejects.toBeDefined();
    await expect(body({ items: Array.from({ length: 50 }, () => item) }, BatchDistributionsDto)).resolves.toBeDefined();
    await expect(
      body({ items: [{ ...item, status: 'QUEUED' }] }, BatchDistributionsDto),
    ).rejects.toBeDefined();
    await expect(body({ items: [item], extra: true }, BatchDistributionsDto)).rejects.toBeDefined();
  });

  it('list query DTO transforms numeric strings and rejects out-of-range paging / bad enums', async () => {
    const parsed = await query({ page: '2', page_size: '50', status: 'FAILED' }, ListDistributionsQueryDto);
    expect(parsed.page).toBe(2);
    expect(parsed.page_size).toBe(50);
    await expect(query({ page: '0' }, ListDistributionsQueryDto)).rejects.toBeDefined();
    await expect(query({ page: 'abc' }, ListDistributionsQueryDto)).rejects.toBeDefined();
    await expect(query({ page_size: '101' }, ListDistributionsQueryDto)).rejects.toBeDefined();
    await expect(query({ status: 'PUBLISHED' }, ListDistributionsQueryDto)).rejects.toBeDefined();
    await expect(query({ channel_account_id: 'nope' }, ListDistributionsQueryDto)).rejects.toBeDefined();
    await expect(query({ tenant_id: ASSET_ID }, ListDistributionsQueryDto)).rejects.toBeDefined();
  });

  it('ImportAssetDto validates file metadata strictly', async () => {
    const valid = {
      title: 'Spring lookbook',
      file_id: FILE_ID,
      file_name: 'lookbook.pdf',
      content_type: 'application/pdf',
      size_bytes: 1024,
      sha256: 'a'.repeat(64),
      tags: ['spring', 'look-2026'],
    };
    await expect(body(valid, ImportAssetDto)).resolves.toBeDefined();
    await expect(body({ ...valid, size_bytes: -1 }, ImportAssetDto)).rejects.toBeDefined();
    await expect(body({ ...valid, size_bytes: 1.5 }, ImportAssetDto)).rejects.toBeDefined();
    await expect(body({ ...valid, content_type: 'PNG' }, ImportAssetDto)).rejects.toBeDefined();
    await expect(body({ ...valid, sha256: 'abc' }, ImportAssetDto)).rejects.toBeDefined();
    await expect(body({ ...valid, source_type: 'SCRAPE' }, ImportAssetDto)).rejects.toBeDefined();
    await expect(body({ ...valid, tags: ['dup', 'dup'] }, ImportAssetDto)).rejects.toBeDefined();
    await expect(
      body({ ...valid, tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }, ImportAssetDto),
    ).rejects.toBeDefined();
    await expect(body({ ...valid, status: 'ACTIVE' }, ImportAssetDto)).rejects.toBeDefined();
    await expect(body({ ...valid, merchant_id: CHANNEL_ID }, ImportAssetDto)).rejects.toBeDefined();
  });

  it('UpdateAssetDto allows explicit null to clear description / category / cover_file_id', async () => {
    const dto = await body({ description: null, category: null, cover_file_id: null, tags: ['a'] }, UpdateAssetDto);
    expect(dto.description).toBeNull();
    expect(dto.cover_file_id).toBeNull();
    await expect(body({ cover_file_id: 'bad-id' }, UpdateAssetDto)).rejects.toBeDefined();
    await expect(body({ status: 'ARCHIVED' }, UpdateAssetDto)).rejects.toBeDefined();
  });

  it('ReviewAssetDto only accepts APPROVED / REJECTED', async () => {
    await expect(body({ decision: 'APPROVED' }, ReviewAssetDto)).resolves.toBeDefined();
    await expect(body({ decision: 'REJECTED' }, ReviewAssetDto)).resolves.toBeDefined();
    await expect(body({ decision: 'MAYBE' }, ReviewAssetDto)).rejects.toBeDefined();
    await expect(body({ decision: 'APPROVED', note: 'x' }, ReviewAssetDto)).rejects.toBeDefined();
  });

  it('ListAssetsQueryDto validates status / tag / page', async () => {
    await expect(query({ q: 'look', status: 'ACTIVE', tag: 'spring' }, ListAssetsQueryDto)).resolves.toBeDefined();
    await expect(query({ status: 'READY' }, ListAssetsQueryDto)).rejects.toBeDefined();
    await expect(query({ tag: 'has space' }, ListAssetsQueryDto)).rejects.toBeDefined();
    await expect(query({ page_size: '0' }, ListAssetsQueryDto)).rejects.toBeDefined();
  });

  it('CreateLeadDto validates consent status, email, phone and rejects unknown fields', async () => {
    const valid = {
      display_name: 'Li',
      contact_email: 'Li@Example.com',
      consent_status: 'CONSENTED',
      consent_source: 'checkout-form',
    };
    const dto = await body(valid, CreateLeadDto);
    expect(dto.contact_email).toBe('Li@Example.com');
    await expect(body({ ...valid, consent_status: 'MAYBE' }, CreateLeadDto)).rejects.toBeDefined();
    await expect(body({ ...valid, contact_email: 'not-an-email' }, CreateLeadDto)).rejects.toBeDefined();
    await expect(body({ ...valid, contact_phone: 'abc' }, CreateLeadDto)).rejects.toBeDefined();
    await expect(body({ ...valid, contact_phone: '+86 138-0013-8000' }, CreateLeadDto)).resolves.toBeDefined();
    await expect(body({ ...valid, tenant_id: ASSET_ID }, CreateLeadDto)).rejects.toBeDefined();
    await expect(body({ ...valid, source_channel_account_id: 'x' }, CreateLeadDto)).rejects.toBeDefined();
    await expect(body({ display_name: 'anon', consent_status: 'UNKNOWN' }, CreateLeadDto)).resolves.toBeDefined();
  });

  it('UpdateLeadDto and AddLeadActivityDto restrict fields', async () => {
    await expect(body({ status: 'CONTACTED', assigned_to: null }, UpdateLeadDto)).resolves.toBeDefined();
    await expect(body({ status: 'WON' }, UpdateLeadDto)).rejects.toBeDefined();
    await expect(body({ converted_order_no: 'ORDER-1' }, UpdateLeadDto)).rejects.toBeDefined();
    await expect(body({ converted_order_no: 'GC-20261216-ABCD1234' }, UpdateLeadDto)).resolves.toBeDefined();
    await expect(body({ activity_type: 'STATUS_CHANGE' }, AddLeadActivityDto)).rejects.toBeDefined();
    await expect(body({ activity_type: 'NOTE', note: 'called' }, AddLeadActivityDto)).resolves.toBeDefined();
    await expect(body({ activity_type: 'CONVERSION', converted_order_no: 'GC-1' }, AddLeadActivityDto)).rejects.toBeDefined();
    await expect(body({ activity_type: 'ASSIGNMENT', assigned_to: 'staff-1' }, AddLeadActivityDto)).resolves.toBeDefined();
  });

  it('campaign DTOs validate status targets and ISO timestamps', async () => {
    await expect(body({ name: 'Launch', starts_at: '2026-12-01T00:00:00.000Z' }, CreateCampaignDto)).resolves.toBeDefined();
    await expect(body({ name: 'Launch', starts_at: 'someday' }, CreateCampaignDto)).rejects.toBeDefined();
    await expect(body({ status: 'DRAFT' }, CampaignStatusDto)).rejects.toBeDefined();
    await expect(body({ status: 'ACTIVE' }, CampaignStatusDto)).resolves.toBeDefined();
    await expect(body({ status: 'PAUSED' }, CampaignStatusDto)).resolves.toBeDefined();
    await expect(body({ status: 'ENDED' }, CampaignStatusDto)).resolves.toBeDefined();
  });

  it('CreateTrackingLinkDto validates destination_path and refuses client-supplied slug', async () => {
    const valid = { campaign_id: CAMPAIGN_ID, destination_path: '/products/spring-look' };
    await expect(body(valid, CreateTrackingLinkDto)).resolves.toBeDefined();
    for (const bad of ['https://evil.example/x', '//evil.example', 'no-leading-slash', '/a/../b', '/a b']) {
      await expect(body({ ...valid, destination_path: bad }, CreateTrackingLinkDto)).rejects.toBeDefined();
    }
    await expect(body({ ...valid, slug: 'abcdefghij' }, CreateTrackingLinkDto)).rejects.toBeDefined();
    await expect(body({ ...valid, channel_account_id: 'bad' }, CreateTrackingLinkDto)).rejects.toBeDefined();
  });

  it('IngestAttributionDto accepts only 10-char base36 slugs and VISIT/CLICK events', async () => {
    await expect(body({ slug: 'ab12cd34ef', visitor_ref: 'v-1', event_type: 'VISIT' }, IngestAttributionDto)).resolves.toBeDefined();
    await expect(body({ slug: 'SHORT', visitor_ref: 'v-1', event_type: 'VISIT' }, IngestAttributionDto)).rejects.toBeDefined();
    await expect(body({ slug: 'ab12cd34ef', visitor_ref: 'v-1', event_type: 'IMPRESSION' }, IngestAttributionDto)).rejects.toBeDefined();
    await expect(body({ slug: 'ab12cd34ef', visitor_ref: 'bad ref!', event_type: 'CLICK' }, IngestAttributionDto)).rejects.toBeDefined();
  });

  it('insight action requires a note; dismiss note is optional', async () => {
    await expect(body({ note: 'bumped budget' }, InsightActionDto)).resolves.toBeDefined();
    await expect(body({}, InsightActionDto)).rejects.toBeDefined();
    await expect(body({ note: '' }, InsightActionDto)).rejects.toBeDefined();
    await expect(body({}, InsightDismissDto)).resolves.toBeDefined();
    await expect(body({ note: 'not relevant' }, InsightDismissDto)).resolves.toBeDefined();
  });

  it('analytics DTOs constrain days and refresh day keys', async () => {
    const parsed = await query({ days: '30' }, AnalyticsOverviewQueryDto);
    expect(parsed.days).toBe(30);
    await expect(query({ days: '9' }, AnalyticsOverviewQueryDto)).rejects.toBeDefined();
    await expect(query({ channel_account_id: 'x' }, AnalyticsOverviewQueryDto)).rejects.toBeDefined();
    await expect(body({ day: '2026-12-16' }, RefreshAnalyticsDto)).resolves.toBeDefined();
    // Format is enforced at the DTO; calendar validity (e.g. 2026-13-99) is rejected in the service via parseUtcDayKey.
    await expect(body({ day: '2026-12-16T00:00:00Z' }, RefreshAnalyticsDto)).rejects.toBeDefined();
    await expect(body({ day: '16-12-2026' }, RefreshAnalyticsDto)).rejects.toBeDefined();
    await expect(body({ days: 91 }, RefreshAnalyticsDto)).rejects.toBeDefined();
    await expect(body({ days: 0 }, RefreshAnalyticsDto)).rejects.toBeDefined();
    await expect(body({ days: 30 }, RefreshAnalyticsDto)).resolves.toBeDefined();
  });
});
