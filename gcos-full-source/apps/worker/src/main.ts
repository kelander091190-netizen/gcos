import { GcosWorker } from './worker';

async function bootstrap(): Promise<void> {
  const worker = new GcosWorker();
  // eslint-disable-next-line no-console
  console.log('[worker] GCOS worker started (health + gcos-file-scan + gcos-notification-relay)');

  // Opt-in only. The default is no scheduled relay; no notification is sent.
  if (process.env.NOTIFICATION_RELAY_ENABLED === 'true') {
    // Phase 9 fault-injection override only. Default (0) keeps the 60s
    // production-equivalent schedule unchanged.
    const interval = Number(process.env.GCOS_P9_RELAY_INTERVAL_MS ?? '0');
    await worker.startNotificationRelaySchedule(
      Number.isFinite(interval) && interval > 0 ? interval : undefined,
    );
  }

  const shutdown = async (signal: string) => {
    // eslint-disable-next-line no-console
    console.log(`[worker] received ${signal}, shutting down`);
    await worker.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

void bootstrap();
