import { describe, it, expect } from 'vitest';
import { isUlid, newUlid } from './ulid';

describe('ulid', () => {
  it('generates a valid 26-char ULID matching the baseline pattern', () => {
    const id = newUlid();
    expect(id).toHaveLength(26);
    expect(isUlid(id)).toBe(true);
  });

  it('rejects invalid IDs', () => {
    expect(isUlid('short')).toBe(false);
    expect(isUlid('I'.repeat(26))).toBe(false); // 'I' not in Crockford set
  });
});
