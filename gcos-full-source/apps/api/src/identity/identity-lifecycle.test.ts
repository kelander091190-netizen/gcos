import { newUlid } from '@gcos/shared';
import { describe, expect, it } from 'vitest';
import { MockIdentityProvider } from './identity-provider.mock';
import { InMemoryMerchantEntityBinding } from './merchant-entity-binding';
import { InMemoryIdentityRepository, MockIdentityStorage } from './identity.repository';
import { IdentityService } from './identity.service';

const entityInput = {
  legalName: '内部模拟科技有限公司',
  registrationNumber: 'MOCK-REG-001',
  countryCode: 'CN',
  registeredAddress: '示例地址 1 号',
  note: '首次提交',
};

function makeService() {
  const repository = new InMemoryIdentityRepository();
  const storage = new MockIdentityStorage();
  return {
    repository,
    storage,
    service: new IdentityService(repository, storage, new InMemoryMerchantEntityBinding()),
  };
}

describe('identity lifecycle state machine', () => {
  it('registers entity, sole proprietor and individual creator subject profiles', async () => {
    const { service } = makeService();
    const tenantId = newUlid();
    const actor = newUlid();
    for (const subjectType of ['ENTITY', 'SOLE_PROPRIETOR', 'INDIVIDUAL_CREATOR'] as const) {
      const profile = await service.upsertSubjectProfile(tenantId, actor, 'MERCHANT_OWNER', {
        ...entityInput,
        subjectType,
      });
      expect(profile.subject_type).toBe(subjectType);
      expect(profile.tenant_id).toBe(tenantId);
      expect(profile.verification_mode).toBe('INTERNAL_SIMULATION');
      expect(profile.provider_verification).toBe('NOT_PERFORMED');
    }
    expect(await service.listSubjectProfiles(tenantId, 'MERCHANT_OWNER')).toHaveLength(3);
  });

  it('appeals a rejected KYB case back to PENDING and records append-only history', async () => {
    const { service, repository } = makeService();
    const tenantId = newUlid();
    const actor = newUlid();
    await service.submitKyb(tenantId, actor, 'MERCHANT_OWNER', entityInput);
    const cases = await service.listCases(tenantId, 'MERCHANT_OWNER');
    const caseId = cases[0].id;
    await service.recordVerificationDecision(
      tenantId,
      newUlid(),
      'PLATFORM_ADMIN',
      caseId,
      'REJECTED',
      'DOCUMENT_INCOMPLETE',
    );
    expect((await service.getKybStatus(tenantId, 'MERCHANT_OWNER')).review_state).toBe('REJECTED');

    const appealed = await service.appealDecision(
      tenantId,
      actor,
      'MERCHANT_OWNER',
      caseId,
      '补充材料后申诉',
    );
    expect(appealed.state).toBe('PENDING');
    expect((await service.getKybStatus(tenantId, 'MERCHANT_OWNER')).display_state).toBe(
      'RESUBMITTED',
    );
    const history = await repository.listHistory(tenantId, caseId);
    expect(history.map((item) => item.action)).toContain('MERCHANT_APPEALED');
    expect(history).toHaveLength(3);

    await expect(
      service.appealDecision(tenantId, actor, 'MERCHANT_OWNER', caseId, '重复申诉'),
    ).rejects.toMatchObject({ code: 'IDENTITY_STATE_CONFLICT' });
  });

  it('appeals a rejected KYC case without granting verification', async () => {
    const { service, repository } = makeService();
    const tenantId = newUlid();
    const actor = newUlid();
    const person = await service.createNaturalPerson(tenantId, actor, 'MERCHANT_OWNER', {
      displayName: '创作者甲',
      nationality: 'CN',
      maskedBirthDate: '1990-**',
    });
    const opened = await service.openKycCase(
      tenantId,
      actor,
      'MERCHANT_OWNER',
      person.id,
      '创作者 KYC',
    );
    const submitted = await service.submitKycCase(
      tenantId,
      actor,
      'MERCHANT_OWNER',
      opened.id,
      '创作者资料',
    );
    expect(submitted.state).toBe('PENDING');
    await service.recordVerificationDecision(
      tenantId,
      newUlid(),
      'PLATFORM_ADMIN',
      opened.id,
      'REJECTED',
      'NEEDS_BETTER_EVIDENCE',
    );
    const appealed = await service.appealDecision(
      tenantId,
      actor,
      'MERCHANT_OWNER',
      opened.id,
      '重新提交',
    );
    expect(appealed.state).toBe('PENDING');
    expect(appealed.verification_mode).toBe('INTERNAL_SIMULATION');
    const history = await repository.listHistory(tenantId, opened.id);
    expect(history.map((item) => item.action)).toContain('KYC_APPEALED');
  });

  it('never derives payout eligibility from review state', async () => {
    const { service } = makeService();
    const tenantId = newUlid();
    await service.submitKyb(tenantId, newUlid(), 'MERCHANT_OWNER', entityInput);
    const cases = await service.listCases(tenantId, 'MERCHANT_OWNER');
    await service.recordVerificationDecision(
      tenantId,
      newUlid(),
      'PLATFORM_ADMIN',
      cases[0].id,
      'APPROVED',
    );
    const eligibility = await service.getReviewEligibility(tenantId, 'MERCHANT_OWNER');
    expect(eligibility.identity_review_state).toBe('APPROVED');
    expect(eligibility.payout_eligibility).toBe('NOT_DERIVED_FROM_IDENTITY_REVIEW');
    expect(eligibility.payment_capability).toBe('UNCHANGED_BY_IDENTITY_REVIEW');
    expect(eligibility.provider_verification).toBe('NOT_PERFORMED');
  });

  it('registers evidence metadata, records delete request and audit', async () => {
    const { service, storage } = makeService();
    const tenantId = newUlid();
    const actor = newUlid();
    await service.submitKyb(tenantId, actor, 'MERCHANT_OWNER', entityInput);
    const caseId = (await service.listCases(tenantId, 'MERCHANT_OWNER'))[0].id;
    const object = await service.registerIdentityObject(tenantId, actor, 'MERCHANT_OWNER', {
      caseId,
      purpose: 'KYB_VERIFICATION',
      sha256: 'd'.repeat(64),
      sizeBytes: 32,
      contentType: 'application/pdf',
    });
    expect(object.status).toBe('METADATA_RECORDED');
    expect(object.object_ref.startsWith('mock://')).toBe(true);
    const deleted = await service.requestIdentityDelete(
      tenantId,
      actor,
      'MERCHANT_OWNER',
      object.object_id,
      'KYB_VERIFICATION',
      caseId,
    );
    expect(deleted.status).toBe('DELETE_REQUESTED');
    expect(
      (await storage.listAudit(tenantId)).some((item) => item.action === 'DELETE_REQUEST'),
    ).toBe(true);
  });

  it('mock provider boundary never performs verification', async () => {
    const provider = new MockIdentityProvider();
    const result = await provider.verify({ caseId: newUlid(), subjectType: 'PERSON' });
    expect(result.verification_mode).toBe('INTERNAL_SIMULATION');
    expect(result.provider_verification).toBe('NOT_PERFORMED');
    expect(result.provider_verification_result).toBe('NOT_PERFORMED');
    expect(result.review_authority_label).toBe('PLATFORM_INTERNAL_SIMULATION');
  });
});
