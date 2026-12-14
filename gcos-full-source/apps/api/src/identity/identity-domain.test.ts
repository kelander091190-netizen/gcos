import { describe, expect, it } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { newUlid } from '@gcos/shared';
import { IdentityDomainError } from './identity.errors';
import { InMemoryIdentityRepository, MockIdentityStorage } from './identity.repository';
import { IdentityService } from './identity.service';
import { MerchantKybSubmitDto, NaturalPersonInputDto } from './identity.dto';
import {
  displayKybState,
  isAllowedKycTransition,
  isAllowedPlatformKybTransition,
  sha256Json,
} from './identity.types';

const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

function makeService() {
  const repository = new InMemoryIdentityRepository();
  const storage = new MockIdentityStorage();
  return { repository, storage, service: new IdentityService(repository, storage) };
}

const entityInput = {
  legalName: '创作者科技有限公司',
  registrationNumber: '91310000MA1FL0AB2C',
  countryCode: 'CN',
  registeredAddress: '上海市浦东新区示例路 1 号',
  contactEmail: 'business@example.com',
  note: '首次提交',
};

describe('Phase 3.1 A-D identity domain', () => {
  it('derives the six KYB display labels without adding database enum values', () => {
    expect(
      displayKybState({ reviewState: 'NOT_SUBMITTED', submissionCount: 0, hasSubmission: false }),
    ).toBe('NOT_SUBMITTED');
    expect(
      displayKybState({ reviewState: 'PENDING', submissionCount: 1, hasSubmission: true }),
    ).toBe('SUBMITTED');
    expect(
      displayKybState({ reviewState: 'PENDING', submissionCount: 2, hasSubmission: true }),
    ).toBe('RESUBMITTED');
    expect(
      displayKybState({ reviewState: 'NEEDS_INFO', submissionCount: 2, hasSubmission: true }),
    ).toBe('NEEDS_INFO');
    expect(
      displayKybState({ reviewState: 'APPROVED', submissionCount: 1, hasSubmission: true }),
    ).toBe('APPROVED');
    expect(
      displayKybState({ reviewState: 'REJECTED', submissionCount: 1, hasSubmission: true }),
    ).toBe('REJECTED');
  });

  it('keeps platform KYB transitions identical to the 0026 whitelist', () => {
    expect(isAllowedPlatformKybTransition('NOT_SUBMITTED', 'PENDING')).toBe(true);
    expect(isAllowedPlatformKybTransition('PENDING', 'APPROVED')).toBe(true);
    expect(isAllowedPlatformKybTransition('PENDING', 'REJECTED')).toBe(true);
    expect(isAllowedPlatformKybTransition('PENDING', 'NEEDS_INFO')).toBe(true);
    expect(isAllowedPlatformKybTransition('NEEDS_INFO', 'PENDING')).toBe(true);
    expect(isAllowedPlatformKybTransition('APPROVED', 'PENDING')).toBe(false);
    expect(isAllowedPlatformKybTransition('REJECTED', 'PENDING')).toBe(false);
    expect(isAllowedPlatformKybTransition('PENDING', 'PENDING')).toBe(false);
  });

  it('keeps KYC status independent from merchant_review transitions', () => {
    expect(isAllowedKycTransition('NOT_SUBMITTED', 'PENDING')).toBe(true);
    expect(isAllowedKycTransition('PENDING', 'VERIFIED')).toBe(true);
    expect(isAllowedKycTransition('VERIFIED', 'SUSPENDED')).toBe(true);
    expect(isAllowedKycTransition('REJECTED', 'PENDING')).toBe(false);
    expect(isAllowedKycTransition('NOT_SUBMITTED', 'APPROVED' as never)).toBe(false);
  });

  it('produces deterministic metadata digests', () => {
    expect(sha256Json({ b: 1, a: 2 })).toBe(sha256Json({ a: 2, b: 1 }));
    expect(sha256Json({ a: 1 })).not.toBe(sha256Json({ a: 2 }));
  });

  it('starts with NOT_SUBMITTED and accepts merchant KYB submission', async () => {
    const { service } = makeService();
    const tenantId = newUlid();
    const before = await service.getKybStatus(tenantId, 'MERCHANT_OWNER');
    expect(before.display_state).toBe('NOT_SUBMITTED');
    expect(before.storage_mode).toBe('NON_PERSISTENT_MOCK');

    const after = await service.submitKyb(tenantId, newUlid(), 'MERCHANT_OWNER', entityInput);
    expect(after.display_state).toBe('SUBMITTED');
    expect(after.review_state).toBe('PENDING');
    expect(after.submission_count).toBe(1);
    expect(after.review_case_id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  });

  it('marks a second submission as RESUBMITTED and appends history', async () => {
    const { service } = makeService();
    const tenantId = newUlid();
    const actor = newUlid();
    await service.submitKyb(tenantId, actor, 'MERCHANT_OWNER', entityInput);
    const second = await service.submitKyb(tenantId, actor, 'MERCHANT_OWNER', {
      ...entityInput,
      note: '补充注册资本与联系人',
      supplement: true,
    });
    expect(second.display_state).toBe('RESUBMITTED');
    expect(second.submission_count).toBe(2);
    const history = await service.getKybHistory(tenantId, 'MERCHANT_OWNER');
    expect(history.map((item) => item.action)).toEqual([
      'MERCHANT_SUBMITTED',
      'MERCHANT_SUPPLEMENTED',
    ]);
  });

  it('blocks merchant resubmission after a platform terminal decision', async () => {
    const { service } = makeService();
    const tenantId = newUlid();
    const actor = newUlid();
    const submitted = await service.submitKyb(tenantId, actor, 'MERCHANT_OWNER', entityInput);
    await service.recordVerificationDecision(
      tenantId,
      newUlid(),
      'PLATFORM_ADMIN',
      submitted.review_case_id!,
      'APPROVED',
    );
    await expect(
      service.submitKyb(tenantId, actor, 'MERCHANT_OWNER', entityInput),
    ).rejects.toMatchObject({ code: 'IDENTITY_STATE_CONFLICT' });
  });

  it('rejects non-owner merchant role', async () => {
    const { service } = makeService();
    await expect(service.getKybStatus(newUlid(), 'MERCHANT_STAFF')).rejects.toMatchObject({
      code: 'IDENTITY_FORBIDDEN',
    });
  });

  it('rejects forged tenant_id in the KYB DTO via whitelist validation', async () => {
    await expect(
      pipe.transform(
        { ...entityInput, tenant_id: newUlid() },
        { type: 'body', metatype: MerchantKybSubmitDto },
      ),
    ).rejects.toBeDefined();
  });

  it('rejects full birth dates in the natural-person DTO', async () => {
    const errors = await validate(
      plainToInstance(NaturalPersonInputDto, {
        displayName: '张三',
        nationality: 'CN',
        maskedBirthDate: '1990-01-02',
      }),
    );
    expect(errors.some((error) => error.property === 'maskedBirthDate')).toBe(true);
  });

  it('creates entity-person relationships with independent roles', async () => {
    const { service } = makeService();
    const tenantId = newUlid();
    const actor = newUlid();
    const submitted = await service.submitKyb(tenantId, actor, 'MERCHANT_OWNER', entityInput);
    const person = await service.createNaturalPerson(tenantId, actor, 'MERCHANT_OWNER', {
      displayName: '受益人甲',
      nationality: 'CN',
      maskedBirthDate: '1990-**',
    });
    const ubo = await service.createPersonRelationship(tenantId, actor, 'MERCHANT_OWNER', {
      entityId: (await service.listCases(tenantId, 'MERCHANT_OWNER')).find(
        (c) => c.id === submitted.review_case_id,
      )!.subject_id,
      personId: person.id,
      role: 'UBO',
      scope: 'ownership >= 25%',
    });
    const director = await service.createPersonRelationship(tenantId, actor, 'MERCHANT_OWNER', {
      entityId: ubo.entity_id,
      personId: person.id,
      role: 'DIRECTOR',
      scope: 'board member',
    });
    expect(director.role).toBe('DIRECTOR');
    const rows = await service.listRelationships(tenantId, 'MERCHANT_OWNER');
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((item) => item.role))).toEqual(new Set(['UBO', 'DIRECTOR']));
  });

  it('opens a KYC case without changing merchant KYB status', async () => {
    const { service } = makeService();
    const tenantId = newUlid();
    const actor = newUlid();
    const submitted = await service.submitKyb(tenantId, actor, 'MERCHANT_OWNER', entityInput);
    const person = await service.createNaturalPerson(tenantId, actor, 'MERCHANT_OWNER', {
      displayName: '法定代表人乙',
    });
    const kyc = await service.openKycCase(tenantId, actor, 'MERCHANT_OWNER', person.id);
    expect(kyc.type).toBe('KYC');
    expect(kyc.state).toBe('NOT_SUBMITTED');
    const after = await service.getKybStatus(tenantId, 'MERCHANT_OWNER');
    expect(after.review_state).toBe(submitted.review_state);
    expect(after.submission_count).toBe(submitted.submission_count);
  });

  it('records platform decisions and appends immutable case history', async () => {
    const { service } = makeService();
    const tenantId = newUlid();
    const actor = newUlid();
    const submitted = await service.submitKyb(tenantId, actor, 'MERCHANT_OWNER', entityInput);
    const needsInfo = await service.recordVerificationDecision(
      tenantId,
      newUlid(),
      'PLATFORM_OWNER',
      submitted.review_case_id!,
      'NEEDS_INFO',
      'DOCUMENT_QUALITY',
    );
    expect(needsInfo.state).toBe('NEEDS_INFO');
    const resubmitted = await service.submitKyb(tenantId, actor, 'MERCHANT_OWNER', {
      ...entityInput,
      note: '补充清晰资料',
    });
    expect(resubmitted.display_state).toBe('RESUBMITTED');
    const approved = await service.recordVerificationDecision(
      tenantId,
      newUlid(),
      'PLATFORM_ADMIN',
      submitted.review_case_id!,
      'APPROVED',
    );
    expect(approved.state).toBe('APPROVED');
    const history = await service.listCaseHistory(
      tenantId,
      'MERCHANT_OWNER',
      submitted.review_case_id!,
    );
    expect(history.map((item) => item.action)).toEqual([
      'MERCHANT_SUBMITTED',
      'PLATFORM_NEEDS_INFO',
      'MERCHANT_SUPPLEMENTED',
      'PLATFORM_APPROVED',
    ]);
  });

  it('does not allow platform decisions from non-owner/admin roles', async () => {
    const { service } = makeService();
    await expect(
      service.recordVerificationDecision(
        newUlid(),
        newUlid(),
        'PLATFORM_REVIEWER',
        newUlid(),
        'APPROVED',
      ),
    ).rejects.toMatchObject({ code: 'IDENTITY_FORBIDDEN' });
  });

  it('audits verified metadata access and denies cross-purpose access', async () => {
    const { service, repository } = makeService();
    const tenantId = newUlid();
    const actor = newUlid();
    const submitted = await service.submitKyb(tenantId, actor, 'MERCHANT_OWNER', entityInput);
    const evidence = await repository.listEvidence(tenantId, submitted.review_case_id!);
    const metadata = await service.readIdentityMetadata(
      tenantId,
      actor,
      'MERCHANT_OWNER',
      evidence[0].objectId,
      'KYB_VERIFICATION',
      submitted.review_case_id!,
    );
    expect(metadata.object_ref).toMatch(/^mock:\/\/identity\//);
    await expect(
      service.readIdentityMetadata(
        tenantId,
        actor,
        'MERCHANT_OWNER',
        evidence[0].objectId,
        'KYC_VERIFICATION',
        submitted.review_case_id!,
      ),
    ).rejects.toMatchObject({ code: 'IDENTITY_ACCESS_DENIED' });
    const audit = await service.listAccessAudit(tenantId, 'MERCHANT_OWNER');
    expect(audit.map((item) => item.result)).toEqual(['ALLOWED_METADATA', 'DENIED_BY_POLICY']);
  });

  it('denies identity batch export and never returns document bytes', async () => {
    const { service } = makeService();
    const tenantId = newUlid();
    const result = await service.requestIdentityExport(
      tenantId,
      newUlid(),
      'MERCHANT_OWNER',
      'KYB_VERIFICATION',
    );
    expect(result).toEqual({ allowed: false, reason: 'BATCH_EXPORT_DISABLED' });
    const audit = await service.listAccessAudit(tenantId, 'MERCHANT_OWNER');
    expect(audit[0].action).toBe('EXPORT');
    expect(audit[0].result).toBe('DENIED_BY_POLICY');
  });

  it('isolates identity data by tenant', async () => {
    const { service } = makeService();
    const tenantA = newUlid();
    const tenantB = newUlid();
    await service.submitKyb(tenantA, newUlid(), 'MERCHANT_OWNER', entityInput);
    const statusB = await service.getKybStatus(tenantB, 'MERCHANT_OWNER');
    expect(statusB.display_state).toBe('NOT_SUBMITTED');
    expect(await service.getKybHistory(tenantB, 'MERCHANT_OWNER')).toEqual([]);
  });

  it('maps domain errors to stable HTTP envelopes', async () => {
    const { service } = makeService();
    try {
      await service.getKybStatus(newUlid(), 'PLATFORM_ADMIN');
      throw new Error('expected rejection');
    } catch (error) {
      expect(error).toBeInstanceOf(IdentityDomainError);
      expect((error as IdentityDomainError).code).toBe('IDENTITY_FORBIDDEN');
      expect((error as IdentityDomainError).httpStatus).toBe(403);
    }
  });
});
