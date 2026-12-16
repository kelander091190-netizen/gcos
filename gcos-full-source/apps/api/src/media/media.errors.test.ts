import { describe, expect, it } from 'vitest';
import { HttpException } from '@nestjs/common';
import {
  MediaDomainError,
  isUniqueViolation,
  mediaError,
  mediaErrorBody,
  mediaHttpException,
} from './media.errors';
import {
  APPEND_ONLY_MEDIA_TABLES,
  CAMPAIGN_STATUSES,
  LEAD_STATUSES,
  MEDIA_TABLES,
  PRIMARY_ATTRIBUTION_MODEL,
  canTransitionCampaign,
  canTransitionLead,
  type CampaignStatus,
  type LeadStatus,
} from './media.constants';

describe('lead status transition table', () => {
  const allowed: Array<[LeadStatus, LeadStatus]> = [
    ['NEW', 'NEW'], // idempotent no-op status set is accepted
    ['NEW', 'CONTACTED'],
    ['NEW', 'QUALIFIED'],
    ['NEW', 'CONVERTED'],
    ['NEW', 'LOST'],
    ['CONTACTED', 'CONTACTED'],
    ['CONTACTED', 'QUALIFIED'],
    ['CONTACTED', 'CONVERTED'],
    ['CONTACTED', 'LOST'],
    ['QUALIFIED', 'QUALIFIED'],
    ['QUALIFIED', 'CONVERTED'],
    ['QUALIFIED', 'LOST'],
    ['LOST', 'LOST'],
    ['LOST', 'CONTACTED'],
    ['LOST', 'CONVERTED'],
    ['CONVERTED', 'CONVERTED'], // same-state is always an accepted no-op (canTransitionX returns true for from === to)
  ];
  const denied: Array<[LeadStatus, LeadStatus]> = [
    ['CONTACTED', 'NEW'],
    ['QUALIFIED', 'CONTACTED'],
    ['QUALIFIED', 'NEW'],
    ['LOST', 'NEW'],
    ['LOST', 'QUALIFIED'],
    ['CONVERTED', 'NEW'],
    ['CONVERTED', 'CONTACTED'],
    ['CONVERTED', 'QUALIFIED'],
    ['CONVERTED', 'LOST'],
  ];

  it.each(allowed)('allows %s -> %s', (from, to) => {
    expect(canTransitionLead(from, to)).toBe(true);
  });

  it.each(denied)('rejects %s -> %s', (from, to) => {
    expect(canTransitionLead(from, to)).toBe(false);
  });

  it('CONVERTED is a terminal lead state and every other state can reach CONVERTED or LOST', () => {
    for (const from of LEAD_STATUSES) {
      if (from !== 'CONVERTED') {
        expect(canTransitionLead(from, 'CONVERTED')).toBe(true);
        expect(canTransitionLead(from, 'LOST')).toBe(true);
      } else {
        for (const to of LEAD_STATUSES.filter((s) => s !== 'CONVERTED')) {
          expect(canTransitionLead('CONVERTED', to)).toBe(false);
        }
      }
    }
  });
});

describe('campaign status transition table', () => {
  const allowed: Array<[CampaignStatus, CampaignStatus]> = [
    ['DRAFT', 'ACTIVE'],
    ['DRAFT', 'ENDED'],
    ['ACTIVE', 'PAUSED'],
    ['ACTIVE', 'ENDED'],
    ['PAUSED', 'ACTIVE'],
    ['PAUSED', 'ENDED'],
    ['DRAFT', 'DRAFT'],
    ['ACTIVE', 'ACTIVE'],
    ['PAUSED', 'PAUSED'],
    ['ENDED', 'ENDED'], // same-state no-op is accepted
  ];
  const denied: Array<[CampaignStatus, CampaignStatus]> = [
    ['DRAFT', 'PAUSED'],
    ['ACTIVE', 'DRAFT'],
    ['PAUSED', 'DRAFT'],
    ['ENDED', 'DRAFT'],
    ['ENDED', 'ACTIVE'],
    ['ENDED', 'PAUSED'],
  ];

  it.each(allowed)('allows %s -> %s', (from, to) => {
    expect(canTransitionCampaign(from, to)).toBe(true);
  });

  it.each(denied)('rejects %s -> %s', (from, to) => {
    expect(canTransitionCampaign(from, to)).toBe(false);
  });

  it('ENDED is terminal (no transition to any different status)', () => {
    for (const to of CAMPAIGN_STATUSES.filter((s) => s !== 'ENDED')) {
      expect(canTransitionCampaign('ENDED', to)).toBe(false);
    }
  });
});

describe('mediaErrorBody() / mediaHttpException()', () => {
  it('builds the apiError-compatible envelope and omits details when absent', () => {
    const body = mediaErrorBody('MEDIA_NOT_FOUND', 'Asset not found', 'req-1');
    expect(body).toEqual({
      error: { code: 'MEDIA_NOT_FOUND', message: 'Asset not found', request_id: 'req-1', retryable: false },
    });
    expect('details' in body.error).toBe(false);
  });

  it('includes retryable + details when provided', () => {
    const body = mediaErrorBody('MEDIA_SCAN_NOT_CLEAN', 'blocked', 'req-2', false, { scan_status: 'INFECTED' });
    expect(body.error).toMatchObject({ retryable: false, details: { scan_status: 'INFECTED' } });
  });

  it('converts a MediaDomainError into an HttpException with the same status and JSON envelope', () => {
    const error = mediaError.scanNotClean('INFECTED');
    const exception = mediaHttpException(error, 'req-3');
    expect(exception).toBeInstanceOf(HttpException);
    expect(exception.getStatus()).toBe(422);
    const parsed = JSON.parse(String(exception.getResponse()));
    expect(parsed).toEqual({
      error: {
        code: 'MEDIA_SCAN_NOT_CLEAN',
        message: 'Current asset version is not publishable (scan_status=INFECTED)',
        request_id: 'req-3',
        retryable: false,
        details: { scan_status: 'INFECTED' },
      },
    });
  });

  it('uses "unknown" as request_id when the middleware id is missing', () => {
    const parsed = JSON.parse(String(mediaHttpException(mediaError.notFound('Asset'), '').getResponse()));
    expect(parsed.error.request_id).toBe('unknown');
  });

  it('maps unknown errors to an opaque 500 INTERNAL_ERROR without leaking the original message', () => {
    const exception = mediaHttpException(new Error('relation "secret_table" does not exist'), 'req-9');
    expect(exception.getStatus()).toBe(500);
    const parsed = JSON.parse(String(exception.getResponse()));
    expect(parsed.error).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'Internal server error',
      request_id: 'req-9',
      retryable: true,
    });
    expect(JSON.stringify(parsed)).not.toContain('secret_table');
  });
});

describe('mediaError factories', () => {
  const cases: Array<[MediaDomainError, string, number, boolean]> = [
    [mediaError.invalidInput('bad'), 'MEDIA_INVALID_INPUT', 400, false],
    [mediaError.notFound('Lead'), 'MEDIA_NOT_FOUND', 404, false],
    [mediaError.conflict('dup'), 'MEDIA_CONFLICT', 409, false],
    [mediaError.forbidden(), 'MEDIA_FORBIDDEN', 403, false],
    [mediaError.stateConflict('nope'), 'MEDIA_STATE_CONFLICT', 409, false],
    [mediaError.scanNotClean('PENDING_SCAN'), 'MEDIA_SCAN_NOT_CLEAN', 422, false],
    [mediaError.channelUnavailable('down'), 'MEDIA_CHANNEL_UNAVAILABLE', 422, false],
    [mediaError.idempotencyConflict(), 'MEDIA_IDEMPOTENCY_CONFLICT', 409, false],
    [mediaError.merchantBindingRequired(), 'MEDIA_MERCHANT_BINDING_REQUIRED', 409, false],
    [mediaError.fileNotReady('pending'), 'MEDIA_FILE_NOT_READY', 422, false],
    [mediaError.orderNotAttributable('unpaid'), 'MEDIA_ORDER_NOT_ATTRIBUTABLE', 422, false],
  ];

  it.each(cases)('produces %o', (error, code, status, retryable) => {
    expect(error).toBeInstanceOf(MediaDomainError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('MediaDomainError');
    expect(error.code).toBe(code);
    expect(error.status).toBe(status);
    expect(error.retryable).toBe(retryable);
    expect(error.message.length).toBeGreaterThan(0);
  });

  it('notFound() embeds the entity name; default forbidden message is stable', () => {
    expect(mediaError.notFound('Distribution').message).toBe('Distribution not found');
    expect(mediaError.forbidden().message).toBe('Media operation is not permitted');
    expect(mediaError.scanNotClean('QUARANTINED').details).toEqual({ scan_status: 'QUARANTINED' });
  });
});

describe('isUniqueViolation()', () => {
  it('detects pg SQLSTATE 23505 only', () => {
    expect(isUniqueViolation({ code: '23505' })).toBe(true);
    expect(isUniqueViolation({ code: '23503' })).toBe(false);
    expect(isUniqueViolation(new Error('x'))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation(undefined)).toBe(false);
    expect(isUniqueViolation('23505')).toBe(false);
  });
});

describe('media.constants invariants', () => {
  it('lists exactly the 15 migration tables, unique, all media_-prefixed', () => {
    expect(MEDIA_TABLES).toHaveLength(15);
    expect(new Set(MEDIA_TABLES).size).toBe(15);
    for (const table of MEDIA_TABLES) expect(table.startsWith('media_')).toBe(true);
    expect(MEDIA_TABLES).toContain('media_channel_provider');
  });

  it('marks exactly the three append-only fact tables', () => {
    expect([...APPEND_ONLY_MEDIA_TABLES].sort()).toEqual(
      ['media_attribution_touch', 'media_lead_activity', 'media_traffic_event'].sort(),
    );
    for (const table of APPEND_ONLY_MEDIA_TABLES) expect(MEDIA_TABLES).toContain(table);
  });

  it('single reporting attribution model is LAST_TOUCH (no triple counting)', () => {
    expect(PRIMARY_ATTRIBUTION_MODEL).toBe('LAST_TOUCH');
  });
});
