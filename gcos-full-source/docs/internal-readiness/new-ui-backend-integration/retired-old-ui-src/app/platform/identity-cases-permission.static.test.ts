import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const layout = readFileSync(resolve(process.cwd(), 'src/app/platform/layout.tsx'), 'utf8');
const shell = readFileSync(resolve(process.cwd(), 'src/components/platform-shell.tsx'), 'utf8');
const apiController = readFileSync(
  resolve(process.cwd(), '../api/src/identity/platform-identity.controller.ts'),
  'utf8',
);

function permissionNear(source: string, marker: string): string {
  const at = source.indexOf(marker);
  expect(at, `marker not found: ${marker}`).toBeGreaterThan(-1);
  const tail = source.slice(at, at + 260);
  const match = tail.match(/permission:\s*'([^']+)'/);
  expect(match, `no permission near: ${marker}`).not.toBeNull();
  return match![1];
}

describe('Platform identity cases route permission', () => {
  it('layout and platform-shell use the same threshold', () => {
    const layoutPermission = permissionNear(layout, "prefix: '/platform/identity/cases'");
    const shellPermission = permissionNear(shell, "href: '/platform/identity/cases'");
    expect(layoutPermission).toBe(shellPermission);
    expect(layoutPermission).toBe('platform:merchant:read');
  });

  it('the UI threshold does not exceed the backend-guarded permission', () => {
    expect(apiController).toContain("@Controller('platform/identity')");
    expect(apiController).toContain('@UseGuards(PlatformGuard)');
    expect(apiController).toContain("@RequirePlatform('platform:merchant:read')");
    expect(apiController).toContain("@Get('cases')");
  });

  it('states that frontend hiding never replaces server authorization', () => {
    expect(layout).toContain('hasPlatformPermission(identity, required)');
    expect(layout).toContain('服务端已执行真实权限拒绝');
  });
});
