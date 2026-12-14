import {
  InMemoryDisputeRepository,
  InMemoryNotificationRepository,
  InMemoryOpsAuditRepository,
  InMemoryOutboxRepository,
  InMemoryPlatformAdminRepository,
  InMemoryTicketRepository,
  OpsMemoryStore,
} from '../adapters/in-memory-ops.repository';
import { NoopNotificationSink } from '../adapters/noop-notification.sink';
import { PlatformAdminService } from '../ops.admin.service';
import { OpsAuditService } from '../ops.audit';
import { DisputeService } from '../ops.dispute.service';
import { NotificationCenterService } from '../ops.notification';
import type { NotificationSinkPort } from '../ops.ports';
import { TicketService } from '../ops.ticket.service';

/** Pure in-process graph. No Nest bootstrapping, no DB, no external provider. */
export function buildOpsHarness(sink: NotificationSinkPort = new NoopNotificationSink()) {
  const store = new OpsMemoryStore();
  const audit = new OpsAuditService(new InMemoryOpsAuditRepository(store));
  const notifications = new NotificationCenterService(
    new InMemoryNotificationRepository(store),
    new InMemoryOutboxRepository(store),
    sink,
    audit,
  );
  const disputes = new DisputeService(new InMemoryDisputeRepository(store), audit, notifications);
  const tickets = new TicketService(new InMemoryTicketRepository(store), audit, notifications);
  const admin = new PlatformAdminService(new InMemoryPlatformAdminRepository(store), audit);
  return { store, audit, notifications, disputes, tickets, admin };
}
