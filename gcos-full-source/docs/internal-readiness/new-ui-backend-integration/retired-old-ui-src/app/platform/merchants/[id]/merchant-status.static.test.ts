import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const page = readFileSync(
  resolve(process.cwd(), 'src/app/platform/merchants/[id]/page.tsx'),
  'utf8',
);
const controller = readFileSync(
  resolve(process.cwd(), '../api/src/platform/platform.controller.ts'),
  'utf8',
);
const dto = readFileSync(resolve(process.cwd(), '../api/src/platform/platform.dto.ts'), 'utf8');
const service = readFileSync(
  resolve(process.cwd(), '../api/src/platform/platform.service.ts'),
  'utf8',
);

describe('Platform merchant restriction/restore closure', () => {
  it('renders current status, restriction/restore actions and appeal reason', () => {
    expect(page).toContain('当前状态：');
    expect(page).toContain('限制商户');
    expect(page).toContain('恢复商户（申诉复核）');
    expect(page).toContain('申诉复核理由');
  });

  it('shows an audit list from the guarded read-only endpoint', () => {
    expect(page).toContain('platformApi.audit(200)');
    expect(page).toContain("hasPlatformPermission(me, 'platform:audit:read')");
    expect(page).toContain('a.target_id === params.id');
    expect(page).toContain('auditRequestId');
  });

  it('reuses server-side reason validation and password step-up', () => {
    expect(controller).toContain("@RequirePlatform('platform:merchant:suspend')");
    expect(controller).toContain('verifyStepUp(');
    expect(dto).toContain('confirmPassword!: string');
    expect(dto).toContain('@MinLength(3');
    expect(service).toContain('reason.trim().length < 3');
  });
});
