import { describe, it, expect } from 'vitest';
import { ArgumentsHost, BadRequestException, ForbiddenException } from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter';

type Captured = { status: number; body: Record<string, unknown> };

function hostWith(requestId = 'filter-test'): { host: ArgumentsHost; captured: Captured } {
  const captured: Captured = { status: 0, body: {} };
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ requestId }),
      getResponse: () => ({
        status: (s: number) => {
          captured.status = s;
          return { json: (b: Record<string, unknown>) => (captured.body = b) };
        },
      }),
    }),
  } as unknown as ArgumentsHost;
  return { host, captured };
}

const filter = new AllExceptionsFilter();

describe('AllExceptionsFilter field-level validation details (Stage E / task #72 E4)', () => {
  it('includes whitelisted field-level details for a 400 ValidationPipe message array', () => {
    const { host, captured } = hostWith();
    const ex = new BadRequestException({
      message: [
        'email must be an email',
        'password is required',
        'displayName should not be empty',
      ],
      error: 'Bad Request',
      statusCode: 400,
    });
    filter.catch(ex, host);
    expect(captured.status).toBe(400);
    const error = (captured.body as { error: Record<string, unknown> }).error;
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.request_id).toBe('filter-test');
    expect(error.retryable).toBe(false);
    expect(error.details).toEqual([
      { field: 'email', message: 'email must be an email' },
      { field: 'password', message: 'password is required' },
      { field: 'displayName', message: 'displayName should not be empty' },
    ]);
  });

  it('does not echo values, DB text, stack or headers; caps at 20 details', () => {
    const { host, captured } = hostWith();
    const crafted = [
      'email must be an email',
      'token must be abc123secretVALUE', // value echo after predicate -> rejected
      'password must be SELECT * FROM app_user', // DB text -> rejected
      'x-stack must be Error: at /src/secret', // stack-like -> rejected
      'Authorization is not Bearer sk_live_123', // header + secret -> rejected
      ...Array.from({ length: 25 }, (_, i) => `field${i} is required`),
    ];
    filter.catch(new BadRequestException({ message: crafted, statusCode: 400 }), host);
    const error = (captured.body as { error: Record<string, unknown> }).error;
    const details = error.details as Array<{ field: string; message: string }>;
    expect(details.length).toBe(20); // capped
    const joined = JSON.stringify(details);
    for (const leak of ['abc123secretVALUE', 'SELECT', 'app_user', 'at /src', 'Bearer', 'sk_live_123']) {
      expect(joined).not.toContain(leak);
    }
    expect(details.every((d) => /^[A-Za-z][A-Za-z0-9_]*$/.test(d.field))).toBe(true);
  });

  it('preserves the existing error contract for non-400 and semantic-code exceptions', () => {
    // 403 with JSON envelope keeps its semantic code and has no details field.
    const { host, captured } = hostWith('sem-1');
    filter.catch(
      new ForbiddenException(JSON.stringify({ error: { code: 'TENANT_FORBIDDEN', message: 'denied' } })),
      host,
    );
    expect(captured.status).toBe(403);
    const error = (captured.body as { error: Record<string, unknown> }).error;
    expect(error.code).toBe('TENANT_FORBIDDEN');
    expect(error.message).toBe('denied');
    expect(error).not.toHaveProperty('details');

    // 400 without a message array (plain string) is unchanged: no details.
    const second = hostWith('sem-2');
    filter.catch(new BadRequestException('plain bad request'), second.host);
    const error2 = (second.captured.body as { error: Record<string, unknown> }).error;
    expect(error2.code).toBe('VALIDATION_ERROR');
    expect(error2).not.toHaveProperty('details');
  });
});
