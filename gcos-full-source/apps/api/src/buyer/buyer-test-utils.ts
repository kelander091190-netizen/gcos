import type { ExecutionContext } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';

export interface BuyerQueryCall {
  readonly sql: string;
  readonly params: unknown[];
  readonly client: boolean;
}

interface QueryResultLike {
  rows: unknown[];
  rowCount?: number;
}

/** Offline-only fake pool: records SQL, never opens a socket. */
export function makeBuyerFakePool(
  handler: (call: BuyerQueryCall) => QueryResultLike | Promise<QueryResultLike>,
) {
  const calls: BuyerQueryCall[] = [];
  const commits: string[] = [];
  const rollbacks: string[] = [];
  let released = 0;

  const run = async (
    sql: string,
    params: unknown[] = [],
    client: boolean,
  ): Promise<QueryResultLike> => {
    const call: BuyerQueryCall = { sql, params, client };
    calls.push(call);
    if (sql === 'BEGIN') return { rows: [], rowCount: 0 };
    if (sql === 'COMMIT') {
      commits.push('COMMIT');
      return { rows: [], rowCount: 0 };
    }
    if (sql === 'ROLLBACK') {
      rollbacks.push('ROLLBACK');
      return { rows: [], rowCount: 0 };
    }
    return handler(call);
  };

  const queryClient = {
    query: async (sql: string, params?: unknown[]) => run(sql, params ?? [], true),
    release: () => {
      released += 1;
    },
  } as unknown as PoolClient;

  const pool = {
    query: async (sql: string, params?: unknown[]) => run(sql, params ?? [], false),
    connect: async () => queryClient,
  } as unknown as Pool;

  return {
    pool,
    calls,
    commits,
    rollbacks,
    get released() {
      return released;
    },
  };
}

export function makeBuyerContext(req: Record<string, unknown>, res: Record<string, unknown>) {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
    getHandler: () => undefined,
    getClass: () => undefined,
    getType: () => 'http',
  } as unknown as ExecutionContext;
}

export function makeResponseStub() {
  const cookies: Array<{ name: string; value: string; options: Record<string, unknown> }> = [];
  const cleared: Array<{ name: string; options: Record<string, unknown> }> = [];
  return {
    cookies,
    cleared,
    cookie: (name: string, value: string, options: Record<string, unknown>) => {
      cookies.push({ name, value, options });
    },
    clearCookie: (name: string, options: Record<string, unknown>) => {
      cleared.push({ name, options });
    },
  };
}
