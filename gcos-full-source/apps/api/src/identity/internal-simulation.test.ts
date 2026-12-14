import { describe, expect, it } from 'vitest';
import { newUlid } from '@gcos/shared';
import { InMemoryIdentityRepository, MockIdentityStorage } from './identity.repository';
import { InMemoryMerchantEntityBinding } from './merchant-entity-binding';
import { IdentityService } from './identity.service';
import { KYB_REVIEW_STATES, KYC_STATES, INTERNAL_SIMULATION_MARKERS } from './identity.types';

const entityInput = {
  legalName: '内部模拟科技有限公司',
  registrationNumber: 'MOCK-REG-001',
  countryCode: 'CN',
  registeredAddress: '示例地址 1 号',
  contactEmail: 'business@example.com',
  note: '首次提交',
};

function makeService() {
  const repository = new InMemoryIdentityRepository();
  const storage = new MockIdentityStorage();
  const bindings = new InMemoryMerchantEntityBinding();
  return {
    repository,
    storage,
    bindings,
    service: new IdentityService(repository, storage, bindings),
  };
}

describe('work package C - internal simulation identity', () => {
  it('marks every summary as INTERNAL_SIMULATION without touching 0026/KYC enums', async () => {
    const { service } = makeService();
    const tenantId = newUlid();
    const status = await service.getKybStatus(tenantId, 'MERCHANT_OWNER');
    expect(status.verification_mode).toBe('INTERNAL_SIMULATION');
    expect(status.provider_verification).toBe('NOT_PERFORMED');
    expect(status.review_authority_label).toBe('PLATFORM_INTERNAL_SIMULATION');
    expect(status.storage_mode).toBe('NON_PERSISTENT_MOCK');
    expect(KYB_REVIEW_STATES).toEqual([
      'NOT_SUBMITTED',
      'PENDING',
      'APPROVED',
      'REJECTED',
      'NEEDS_INFO',
    ]);
    expect(KYC_STATES).toContain('SUSPENDED');
    expect(KYC_STATES).toContain('WITHDRAWN');

    const submitted = await service.submitKyb(tenantId, newUlid(), 'MERCHANT_OWNER', entityInput);
    const cases = await service.listCases(tenantId, 'MERCHANT_OWNER');
    expect(submitted.verification_mode).toBe('INTERNAL_SIMULATION');
    expect(cases[0].verification_mode).toBe('INTERNAL_SIMULATION');
    expect(cases[0].provider_verification).toBe('NOT_PERFORMED');
  });

  it('exposes a testable persistence contract while the in-memory adapter stays default', async () => {
    const source = new InMemoryIdentityRepository();
    const actor = newUlid();
    const tenantId = newUlid();
    await source.upsertMerchantEntity({
      id: newUlid(),
      tenantId,
      legalName: '快照主体',
      registrationNumber: null,
      countryCode: 'CN',
      registeredAddress: '地址',
      contactEmail: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    await source.appendHistory({
      id: newUlid(),
      tenantId,
      caseId: newUlid(),
      action: 'MERCHANT_SUBMITTED',
      fromState: 'NOT_SUBMITTED',
      toState: 'PENDING',
      actorRef: actor,
      reasonCode: null,
      createdAt: new Date().toISOString(),
    });

    const snapshot = await source.loadSnapshot();
    expect(source.mode).toBe('IN_MEMORY_DEFAULT');
    expect(snapshot.version).toBe(1);
    const target = new InMemoryIdentityRepository();
    await target.saveSnapshot(snapshot);
    const restored = await target.loadSnapshot();
    expect(restored.entities.map((e) => e.legalName)).toEqual(['快照主体']);
    expect(restored.history).toHaveLength(1);
    expect(INTERNAL_SIMULATION_MARKERS.provider_verification).toBe('NOT_PERFORMED');
  });

  it('keeps review history append-only: duplicate ids are rejected', async () => {
    const { repository } = makeService();
    const entry = {
      id: newUlid(),
      tenantId: newUlid(),
      caseId: newUlid(),
      action: 'MERCHANT_SUBMITTED' as const,
      fromState: 'NOT_SUBMITTED',
      toState: 'PENDING',
      actorRef: newUlid(),
      reasonCode: null,
      createdAt: new Date().toISOString(),
    };
    await repository.appendHistory(entry);
    await expect(repository.appendHistory({ ...entry, toState: 'APPROVED' })).rejects.toMatchObject(
      {
        code: 'IDENTITY_STATE_CONFLICT',
      },
    );
    const history = await repository.listHistory(entry.tenantId, entry.caseId);
    expect(history).toHaveLength(1);
    expect(history[0].toState).toBe('PENDING');
  });

  it('isolates tenants: another tenant cannot read a case history', async () => {
    const { service } = makeService();
    const tenantA = newUlid();
    const tenantB = newUlid();
    const submitted = await service.submitKyb(tenantA, newUlid(), 'MERCHANT_OWNER', entityInput);
    await expect(
      service.listCaseHistory(tenantB, 'MERCHANT_OWNER', submitted.review_case_id!),
    ).rejects.toMatchObject({ code: 'IDENTITY_NOT_FOUND', httpStatus: 404 });
    expect(await service.getMerchantEntityBinding(tenantB, 'MERCHANT_OWNER')).toBeNull();
  });

  it('keeps KYC state independent from the KYB review state', async () => {
    const { repository, service } = makeService();
    const tenantId = newUlid();
    const actor = newUlid();
    const submitted = await service.submitKyb(tenantId, actor, 'MERCHANT_OWNER', entityInput);
    const person = await service.createNaturalPerson(tenantId, actor, 'MERCHANT_OWNER', {
      displayName: '关系人甲',
      nationality: 'CN',
      maskedBirthDate: '1990-**',
    });
    const kyc = await service.openKycCase(tenantId, actor, 'MERCHANT_OWNER', person.id);
    // KYC submission is a separate state machine step; seed PENDING explicitly
    // so this test exercises only the decision boundary.
    const kycCase = await repository.getVerificationCase(tenantId, kyc.id);
    await repository.updateVerificationCase({ ...kycCase!, state: 'PENDING' });
    await service.recordVerificationDecision(
      tenantId,
      newUlid(),
      'PLATFORM_ADMIN',
      kyc.id,
      'VERIFIED',
    );
    const status = await service.getKybStatus(tenantId, 'MERCHANT_OWNER');
    expect(status.review_state).toBe('PENDING');
    expect(status.review_case_id).toBe(submitted.review_case_id);
    const kycCases = await service.listCases(tenantId, 'MERCHANT_OWNER', 'KYC');
    expect(kycCases[0].state).toBe('VERIFIED');
  });

  it('supplements and resubmits from NEEDS_INFO but rejects terminal decisions', async () => {
    const { service } = makeService();
    const tenantId = newUlid();
    const actor = newUlid();
    const submitted = await service.submitKyb(tenantId, actor, 'MERCHANT_OWNER', entityInput);
    await service.recordVerificationDecision(
      tenantId,
      newUlid(),
      'PLATFORM_ADMIN',
      submitted.review_case_id!,
      'NEEDS_INFO',
      '缺少主体证明',
    );
    const supplemented = await service.supplementKyb(tenantId, actor, 'MERCHANT_OWNER', {
      ...entityInput,
      note: '已补充主体证明',
    });
    expect(supplemented.submission_count).toBe(2);
    expect(supplemented.display_state).toBe('RESUBMITTED');
    expect(supplemented.last_rejection_reason).toBe('缺少主体证明');

    await service.recordVerificationDecision(
      tenantId,
      newUlid(),
      'PLATFORM_ADMIN',
      submitted.review_case_id!,
      'REJECTED',
      '终态拒绝',
    );
    await expect(
      service.resubmitKyb(tenantId, actor, 'MERCHANT_OWNER', {
        ...entityInput,
        note: '尝试重开',
      }),
    ).rejects.toMatchObject({ code: 'IDENTITY_STATE_CONFLICT' });
    const history = await service.getKybHistory(tenantId, 'MERCHANT_OWNER');
    expect(history.map((item) => item.action)).toEqual([
      'MERCHANT_SUBMITTED',
      'PLATFORM_NEEDS_INFO',
      'MERCHANT_SUPPLEMENTED',
      'PLATFORM_REJECTED',
    ]);
  });

  it('creates an internal-simulation entity binding on KYB submission', async () => {
    const { service } = makeService();
    const tenantId = newUlid();
    expect(await service.getMerchantEntityBinding(tenantId, 'MERCHANT_OWNER')).toBeNull();
    await service.submitKyb(tenantId, newUlid(), 'MERCHANT_OWNER', entityInput);
    const binding = await service.getMerchantEntityBinding(tenantId, 'MERCHANT_OWNER');
    expect(binding?.status).toBe('ACTIVE');
    expect(binding?.verification_mode).toBe('INTERNAL_SIMULATION');
    expect(binding?.storage_mode).toBe('NON_PERSISTENT_MOCK');
  });
});
