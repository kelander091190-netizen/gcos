import { Global, Module } from '@nestjs/common';
import Redis from 'ioredis';
import { RateLimitGuard } from './rate-limit.guard';
import { RATE_LIMIT_STORE } from './rate-limit-tokens';
import { RedisRateLimitStore } from './redis-rate-limit.store';

function readPort(raw: string | undefined): number {
  const port = Number(raw ?? '6379');
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : 6379;
}

/**
 * Reuses the existing ioredis dependency already installed for BullMQ. No new
 * package is introduced. The connection is lazy so importing AppModule does
 * not open a socket before the first rate-limited request.
 */
@Global()
@Module({
  providers: [
    {
      provide: RATE_LIMIT_STORE,
      useFactory: () =>
        new RedisRateLimitStore(
          new Redis({
            host: process.env.REDIS_HOST ?? '127.0.0.1',
            port: readPort(process.env.REDIS_PORT),
            // RATE-LIMIT COLD-START FIX (Phase-3 runtime): lazyConnect:true with
            // enableOfflineQueue:false never opens a socket (eval does not trigger
            // connect), so every rate-limited endpoint failed closed with 503.
            // Connect eagerly; fail-closed semantics are preserved because a
            // missing/broken Redis still makes consume() throw.
            lazyConnect: false,
            enableOfflineQueue: false,
            maxRetriesPerRequest: 1,
          }),
        ),
    },
    RateLimitGuard,
  ],
  exports: [RATE_LIMIT_STORE, RateLimitGuard],
})
export class RateLimitModule {}
