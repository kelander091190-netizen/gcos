import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { ScanQueueModule, ScanQueueService } from './scan-queue';

describe('ScanQueueService without a live Redis', () => {
  it('constructs and shuts down without an unhandled ioredis error event', async () => {
    const service = new ScanQueueService();
    await expect(service.onApplicationShutdown()).resolves.toBeUndefined();
    await expect(service.onApplicationShutdown()).resolves.toBeUndefined();
  });

  it('survives a Nest DI smoke without a live Redis', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [ScanQueueModule] }).compile();
    const app = moduleRef.createNestApplication();
    await app.init();
    await expect(app.close()).resolves.toBeUndefined();
  });

  it('uses lazyConnect, attaches an error listener and disconnects on shutdown', () => {
    const source = readFileSync(join(__dirname, 'scan-queue.ts'), 'utf8');
    expect(source).toContain('lazyConnect: true');
    expect(source).toContain("connection.on('error'");
    expect(source).toContain('this.connection.disconnect()');
    expect(source).toContain("this.connection.status !== 'wait'");
    expect(source).toContain('private getQueue()');
    expect(source).toContain('if (this.queue) await this.queue.close();');
  });
});
