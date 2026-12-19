import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PlatformGuard, RequirePlatform } from './platform.guard';
import { PLATFORM_SESSION_COOKIE } from './platform.guard';

class FakePool {
  permissions: string[] = [];
  async query(_sql: string, _params?: unknown[]) {
    return {
      rowCount: 1,
      rows: [
        {
          user_id: '01H00000000000000000000001',
          role: 'PLATFORM_STAFF',
          email: 'staff@example.test',
          display_name: 'Staff',
          permissions: this.permissions,
        },
      ],
    };
  }
}

@RequirePlatform('platform:audit:read')
class ClassLevelController {
  unannotated() {
    return undefined;
  }

  @RequirePlatform('platform:dashboard:read')
  overridden() {
    return undefined;
  }
}

function contextFor(handler: () => unknown) {
  const req = {
    cookies: { [PLATFORM_SESSION_COOKIE]: 'test-platform-token' },
    requestId: 'req-platform-guard-test',
  };
  const res = { clearCookie: () => undefined };
  return {
    getHandler: () => handler,
    getClass: () => ClassLevelController,
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as never;
}

describe('PlatformGuard class-level permission metadata', () => {
  it('denies an unannotated handler when only the class declares the permission', async () => {
    const pool = new FakePool();
    pool.permissions = ['platform:dashboard:read']; // missing platform:audit:read
    const guard = new PlatformGuard(pool as never, new Reflector());

    await expect(
      guard.canActivate(contextFor(ClassLevelController.prototype.unannotated)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows an unannotated handler when the class permission is present', async () => {
    const pool = new FakePool();
    pool.permissions = ['platform:audit:read'];
    const guard = new PlatformGuard(pool as never, new Reflector());

    await expect(
      guard.canActivate(contextFor(ClassLevelController.prototype.unannotated)),
    ).resolves.toBe(true);
  });

  it('still lets a handler-level permission override the class-level base', async () => {
    const pool = new FakePool();
    pool.permissions = ['platform:dashboard:read'];
    const guard = new PlatformGuard(pool as never, new Reflector());

    await expect(
      guard.canActivate(contextFor(ClassLevelController.prototype.overridden)),
    ).resolves.toBe(true);
  });
});
