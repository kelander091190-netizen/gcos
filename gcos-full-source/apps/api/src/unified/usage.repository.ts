import type { UsageRepository } from './usage-metering';

export const USAGE_REPOSITORY = Symbol('GCOS_USAGE_REPOSITORY');

export type UsageStorePort = UsageRepository;

export { InMemoryUsageRepository } from './usage-metering';
