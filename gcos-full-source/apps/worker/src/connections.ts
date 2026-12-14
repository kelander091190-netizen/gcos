import Redis from 'ioredis';

/** Redis connection settings from environment. No real secrets; local dev only. */
export function redisConfig() {
  return {
    host: process.env.REDIS_HOST ?? 'localhost',
    port: Number(process.env.REDIS_PORT ?? '6379'),
    maxRetriesPerRequest: null as null, // required by BullMQ
    enableReadyCheck: true,
  };
}

export function createRedisConnection(): Redis {
  return new Redis(redisConfig());
}
