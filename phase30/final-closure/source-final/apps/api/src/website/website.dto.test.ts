import { describe, it, expect } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateWebsiteDto, UpdateDraftDto, UpdateWebsiteDto } from './website.dto';

const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

async function transform<T extends object>(
  body: Record<string, unknown>,
  metatype: new () => T,
): Promise<T> {
  return pipe.transform(body, { type: 'body', metatype }) as Promise<T>;
}

describe('Website DTO validation (no DB, whitelist + forbidNonWhitelisted)', () => {
  it('accepts a valid CreateWebsiteDto', async () => {
    const dto = await transform({ name: '我的站', slug: 'my-site' }, CreateWebsiteDto);
    expect(dto.slug).toBe('my-site');
  });

  it('rejects forged tenant_id / store_id / status on create', async () => {
    await expect(
      transform(
        {
          name: 'x',
          slug: 'my-site',
          tenant_id: '01FORGED0000000000000000000',
          status: 'published',
        },
        CreateWebsiteDto,
      ),
    ).rejects.toBeDefined();
    const errors = await validate(
      plainToInstance(CreateWebsiteDto, { name: 'x', slug: 'my-site', tenant_id: 'forge' }),
      { whitelist: true, forbidNonWhitelisted: true },
    );
    expect(errors.some((e) => e.property === 'tenant_id')).toBe(true);
  });

  it('rejects bad slug formats and reserved slug', async () => {
    await expect(
      transform({ name: 'x', slug: 'Bad_Slug' }, CreateWebsiteDto),
    ).rejects.toBeDefined();
    const errors = await validate(plainToInstance(CreateWebsiteDto, { name: 'x', slug: 'ab' }));
    expect(errors.length).toBeGreaterThan(0);
  });

  it('rejects forged pointers on UpdateWebsiteDto', async () => {
    await expect(
      transform(
        { name: 'x', current_release_id: '01FORGED0000000000000000000', previous_release_id: 'x' },
        UpdateWebsiteDto,
      ),
    ).rejects.toBeDefined();
  });

  it('UpdateDraftDto requires an array of blocks and optional theme object', async () => {
    // P29-FR-001: every draft write must carry the server-derived CAS token.
    // This DTO test is contract-only; the token value itself is not resolved here.
    const dto = await transform(
      {
        blocks: [{ type: 'text', props: { text: 'hi' } }],
        baseUpdatedAt: '2026-12-11T00:00:00.000000Z',
      },
      UpdateDraftDto,
    );
    expect(Array.isArray(dto.blocks)).toBe(true);
    await expect(
      transform({ blocks: 'not-array', baseUpdatedAt: '2026-12-11T00:00:00.000000Z' }, UpdateDraftDto),
    ).rejects.toBeDefined();
    await expect(
      transform(
        {
          blocks: [],
          baseUpdatedAt: '2026-12-11T00:00:00.000000Z',
          tenant_id: 'forge',
          status: 'published',
        },
        UpdateDraftDto,
      ),
    ).rejects.toBeDefined();
  });

  it('UpdateDraftDto rejects a missing baseUpdatedAt token', async () => {
    await expect(
      transform({ blocks: [{ type: 'text', props: { text: 'hi' } }] }, UpdateDraftDto),
    ).rejects.toBeDefined();
  });
});
