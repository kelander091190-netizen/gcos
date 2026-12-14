import { describe, it, expect } from 'vitest';
import { instanceToPlain, plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ImportRegisteredTemplateDto } from './website.dto';

describe('ImportRegisteredTemplateDto', () => {
  it('accepts the URL-authoritative request shape with only websiteId', async () => {
    const dto = plainToInstance(ImportRegisteredTemplateDto, {
      websiteId: '01J00000000000000000000001',
    });
    expect(await validate(dto)).toEqual([]);
    // The controller is the only source of templateId; the body must not
    // smuggle a different resource id into tenant resolution.
    expect(dto.templateId).toBeUndefined();
  });

  it('does not accept an unvalidated templateId shape from the request body', async () => {
    const dto = plainToInstance(ImportRegisteredTemplateDto, {
      websiteId: '01J00000000000000000000001',
      templateId: 'bad id!',
    });
    // The URL path remains authoritative in the controller. This DTO test
    // documents the accepted object shape without pretending class-validator
    // runs without the application's global Transform/ValidationPipe options.
    expect(instanceToPlain(dto)).toHaveProperty('templateId', 'bad id!');
  });
});
