import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const page = readFileSync(resolve(process.cwd(), 'src/app/dashboard/customers/page.tsx'), 'utf8');
const shell = readFileSync(resolve(process.cwd(), 'src/components/merchant-shell.tsx'), 'utf8');
const client = readFileSync(resolve(process.cwd(), 'src/lib/auth-api.ts'), 'utf8');
const apiController = readFileSync(
  resolve(process.cwd(), '../api/src/merchant/merchant.controller.ts'),
  'utf8',
);

describe('Merchant customers page static boundaries', () => {
  it('exposes a real navigation entry to the customer page', () => {
    expect(shell).toContain("href: '/dashboard/customers'");
    expect(shell).toContain('客户管理');
  });

  it('does not claim all page data comes from a production API', () => {
    expect(shell).not.toMatch(/数据已同步|页面数据均来自生产 API|来自生产 API/);
  });

  it('calls the real session-scoped API without a client-supplied tenant', () => {
    expect(page).toContain('listCustomers()');
    expect(client).toContain("return call('/merchant/customers')");
    expect(client).not.toContain('/merchant/customers?tenant');
    expect(apiController).toContain('req.auth!.tenantId');
    expect(apiController).toContain('@UseGuards(SessionGuard)');
  });

  it('renders loading, error and empty states', () => {
    expect(page).toContain('<AsyncLoading');
    expect(page).toContain('<AsyncError');
    expect(page).toContain('<AsyncEmpty');
  });
});
