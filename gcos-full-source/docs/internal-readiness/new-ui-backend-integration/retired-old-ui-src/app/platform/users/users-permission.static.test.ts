import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const page = readFileSync(resolve(process.cwd(), 'src/app/platform/users/page.tsx'), 'utf8');
const guard = readFileSync(resolve(process.cwd(), '../api/src/platform/platform.guard.ts'), 'utf8');
const controller = readFileSync(
  resolve(process.cwd(), '../api/src/ops/platform-ops.controller.ts'),
  'utf8',
);
const constants = readFileSync(resolve(process.cwd(), '../api/src/ops/ops.constants.ts'), 'utf8');

describe('Platform user permissions are server-authoritative', () => {
  it('labels the UI as a permission mirror, not an authorization control', () => {
    expect(page).toContain('操作由服务端权限校验');
    expect(page).toContain('界面仅按当前');
    expect(page).toContain('identity.permissions');
    expect(page).toContain("hasPlatformPermission(identity, 'platform:role:manage')");
    expect(page).not.toContain("identity?.role === 'PLATFORM_OWNER'");
  });

  it('PlatformGuard enforces the required permission bit on every request', () => {
    expect(guard).toContain('permissions.includes(required)');
    expect(guard).toContain('PLATFORM_FORBIDDEN');
    expect(controller).toContain('@UseGuards(PlatformGuard)');
    expect(controller).toContain('@RequirePlatform(OPS_PERMISSIONS.ADMIN_MUTATE)');
    expect(constants).toContain("ADMIN_MUTATE: 'platform:role:manage'");
  });
});
