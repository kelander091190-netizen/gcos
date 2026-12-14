import { describe, it, expect } from 'vitest';
import { redisConfig } from './connections';

describe('worker config', () => {
  it('uses local dev redis defaults', () => {
    expect(redisConfig().host).toBe('localhost');
    expect(redisConfig().port).toBe(6379);
    expect(redisConfig().maxRetriesPerRequest).toBeNull();
  });
});
