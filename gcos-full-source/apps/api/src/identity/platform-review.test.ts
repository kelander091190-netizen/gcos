import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import { PlatformGuard, PLATFORM_PERMISSION } from '../platform/platform.guard';
import {
  InMemoryIdentityRepository,
  MockIdentityStorage,
  IDENTITY_REPOSITORY,
  IDENTITY_STORAGE,
} from './identity.repository';
import { InMemoryMerchantEntityBinding, MERCHANT_ENTITY_BINDING } from './merchant-entity-binding';
import { IDENTITY_PLATFORM_STEP_UP } from './identity-step-up';
import { IdentityService } from './identity.service';
import { PlatformIdentityController } from './platform-identity.controller';

const entityInput = {
  legalName: '复核测试主体',
  countryCode: 'CN',
  registeredAddress: '地址',
  note: '首次提交',
};

function request(platform?: { userId: string; role: string }) {
  return { platform, requestId: 'req-1', cookies: {} } as never;
}

describe('work package C - platform manual review permissions', () => {
  let repository: InMemoryIdentityRepository;
  let service: IdentityService;
  let stepUp: { verifyStepUp: ReturnType<typeof vi.fn> };
  let controller: PlatformIdentityController;

  const build = async (withPlatform = true) => {
    const module = await Test.createTestingModule({
      controllers: [PlatformIdentityController],
      providers: [
        IdentityService,
        { provide: IDENTITY_REPOSITORY, useValue: repository },
        { provide: IDENTITY_STORAGE, useValue: new MockIdentityStorage() },
        { provide: MERCHANT_ENTITY_BINDING, useValue: new InMemoryMerchantEntityBinding() },
        { provide: IDENTITY_PLATFORM_STEP_UP, useValue: stepUp },
      ],
    })
      .overrideGuard(PlatformGuard)
      .useValue({
        canActivate: (context: {
          switchToHttp: () => { getRequest: () => { platform?: unknown } };
        }) => {
          if (withPlatform) {
            context.switchToHttp().getRequest().platform = {
              userId: newUlid(),
              role: 'PLATFORM_ADMIN',
              email: 'ops@example.com',
              displayName: 'Ops',
              permissions: ['platform:merchant:read', 'platform:merchant:suspend'],
              sessionId: '',
            };
          }
          return true;
        },
      })
      .compile();
    return module.get(PlatformIdentityController);
  };

  beforeEach(async () => {
    repository = new InMemoryIdentityRepository();
    service = new IdentityService(
      repository,
      new MockIdentityStorage(),
      new InMemoryMerchantEntityBinding(),
    );
    stepUp = { verifyStepUp: vi.fn().mockResolvedValue(undefined) };
    controller = await build();
  });

  it('declares RequirePlatform on every route; decision requires the suspend bit', () => {
    const reflector = new Reflector();
    expect(reflector.get(PLATFORM_PERMISSION, PlatformIdentityController.prototype.cases)).toBe(
      'platform:merchant:read',
    );
    expect(
      reflector.get(PLATFORM_PERMISSION, PlatformIdentityController.prototype.caseHistory),
    ).toBe('platform:merchant:read');
    expect(reflector.get(PLATFORM_PERMISSION, PlatformIdentityController.prototype.decision)).toBe(
      'platform:merchant:suspend',
    );
  });

  it('rejects a non-platform actor at the service boundary', async () => {
    await expect(
      service.platformReviewDecision(
        { userId: newUlid(), role: 'MERCHANT_OWNER' },
        newUlid(),
        'APPROVED',
      ),
    ).rejects.toMatchObject({ code: 'IDENTITY_FORBIDDEN', httpStatus: 403 });
  });

  it('requires a successful step-up before recording any decision', async () => {
    const tenantId = newUlid();
    const submitted = await service.submitKyb(tenantId, newUlid(), 'MERCHANT_OWNER', entityInput);
    stepUp.verifyStepUp.mockRejectedValueOnce(new UnauthorizedException('PLATFORM_STEP_UP_FAILED'));
    await expect(
      controller.decision(
        submitted.review_case_id!,
        { outcome: 'APPROVED', confirmPassword: 'wrong' },
        request({ userId: newUlid(), role: 'PLATFORM_ADMIN' }),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    const status = await service.getKybStatus(tenantId, 'MERCHANT_OWNER');
    expect(status.review_state).toBe('PENDING');
  });

  it('records a manual decision with tenant resolved from the stored case id', async () => {
    const tenantId = newUlid();
    const actor = newUlid();
    const submitted = await service.submitKyb(tenantId, actor, 'MERCHANT_OWNER', entityInput);
    const platformActor = newUlid();
    const result = await controller.decision(
      submitted.review_case_id!,
      { outcome: 'NEEDS_INFO', reasonCode: '补充资料', confirmPassword: 'correct' },
      request({ userId: platformActor, role: 'PLATFORM_ADMIN' }),
    );
    expect(stepUp.verifyStepUp).toHaveBeenCalledWith(platformActor, 'correct');
    const decision = result.data!;
    expect(decision.tenant_id).toBe(tenantId);
    expect(decision.verification_mode).toBe('INTERNAL_SIMULATION');
    expect(decision.provider_verification).toBe('NOT_PERFORMED');
    expect(decision.review_authority_label).toBe('PLATFORM_INTERNAL_SIMULATION');
    const history = await service.listCaseHistory(
      tenantId,
      'MERCHANT_OWNER',
      submitted.review_case_id!,
    );
    expect(history.at(-1)?.action).toBe('PLATFORM_NEEDS_INFO');
    expect(history.at(-1)?.actor_ref).toBe(platformActor);
  });

  it('lists cross-tenant summaries with the simulation markers', async () => {
    const tenantId = newUlid();
    await service.submitKyb(tenantId, newUlid(), 'MERCHANT_OWNER', entityInput);
    const result = await controller.cases(request({ userId: newUlid(), role: 'PLATFORM_ADMIN' }));
    const summaries = result.data!;
    expect(summaries.length).toBeGreaterThan(0);
    expect(summaries[0].tenant_id).toBe(tenantId);
    expect(summaries[0].verification_mode).toBe('INTERNAL_SIMULATION');
  });

  it('denies access when no platform principal is present', async () => {
    const missingPlatformController = await build(false);
    await expect(missingPlatformController.cases(request(undefined))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
