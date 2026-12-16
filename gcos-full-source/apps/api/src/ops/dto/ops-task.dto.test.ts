import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { OpsTaskListQueryDto, parseStrictQueryInt } from './ops-task.dto';

async function validateQuery(raw: Record<string, unknown>) {
  const dto = plainToInstance(OpsTaskListQueryDto, raw);
  return { dto, errors: await validate(dto as object, { whitelist: true }) };
}

describe('parseStrictQueryInt', () => {
  it.each([
    ['0', 0],
    ['1', 1],
    ['50', 50],
    ['200', 200],
    ['100000', 100000],
  ])('accepts canonical integer %s', (input, expected) => {
    expect(parseStrictQueryInt(input)).toBe(expected);
  });

  it.each(['', ' ', '-1', '+1', '1.5', '1e2', '0x10', ' 5', '5 ', '007', 'NaN', 'Infinity', 'abc', '12abc'])(
    'rejects non-canonical input %j as NaN',
    (input) => {
      expect(Number.isNaN(parseStrictQueryInt(input) as number)).toBe(true);
    },
  );

  it('maps undefined to undefined (defaults apply)', () => {
    expect(parseStrictQueryInt(undefined)).toBeUndefined();
  });

  it('rejects non-string values (arrays / numbers / objects)', () => {
    expect(Number.isNaN(parseStrictQueryInt(['1', '2']) as number)).toBe(true);
    expect(Number.isNaN(parseStrictQueryInt(50 as unknown) as number)).toBe(true);
    expect(Number.isNaN(parseStrictQueryInt({} as unknown) as number)).toBe(true);
  });
});

describe('OpsTaskListQueryDto strict pagination (HTTP 400 on invalid input)', () => {
  it('applies defaults limit=50 offset=0 when omitted', async () => {
    const { dto, errors } = await validateQuery({});
    expect(errors).toHaveLength(0);
    expect(dto.limit).toBe(50);
    expect(dto.offset).toBe(0);
  });

  it('accepts valid string integers and transforms them', async () => {
    const { dto, errors } = await validateQuery({ limit: '200', offset: '100000', state: 'OPEN' });
    expect(errors).toHaveLength(0);
    expect(dto.limit).toBe(200);
    expect(dto.offset).toBe(100000);
  });

  it.each([
    { limit: '' },
    { limit: '0' },
    { limit: '-1' },
    { limit: '1.5' },
    { limit: '1e2' },
    { limit: '201' },
    { limit: 'abc' },
    { limit: 'NaN' },
    { limit: 'Infinity' },
    { limit: '007' },
    { offset: '' },
    { offset: '-1' },
    { offset: '0.5' },
    { offset: '1e3' },
    { offset: '100001' },
    { offset: 'abc' },
  ])('rejects %j with a validation error', async (raw) => {
    const { errors } = await validateQuery(raw);
    expect(errors.length).toBeGreaterThan(0);
  });
});
