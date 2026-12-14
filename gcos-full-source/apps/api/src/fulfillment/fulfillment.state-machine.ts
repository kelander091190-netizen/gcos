import {
  EVENT_TARGET_STATE,
  type ServiceOrderEventType,
  type ServiceOrderState,
} from './fulfillment.types';

/**
 * NOT_STARTED -> IN_PROGRESS -> DELIVERED -> COMPLETED.
 * Any non-terminal state may move to BLOCKED / EXCEPTION / CANCELLED.
 * Terminal states reject every further transition.
 */
export function isAllowedServiceOrderTransition(
  from: ServiceOrderState,
  to: ServiceOrderState,
): boolean {
  if (from === 'COMPLETED' || from === 'BLOCKED' || from === 'EXCEPTION' || from === 'CANCELLED') {
    return false;
  }
  if (to === 'BLOCKED' || to === 'EXCEPTION' || to === 'CANCELLED') return true;
  if (from === 'NOT_STARTED') return to === 'IN_PROGRESS';
  if (from === 'IN_PROGRESS') return to === 'DELIVERED';
  if (from === 'DELIVERED') return to === 'COMPLETED';
  return false;
}

export function resolveEventTargetState(
  _from: ServiceOrderState,
  type: ServiceOrderEventType,
): ServiceOrderState {
  return EVENT_TARGET_STATE[type];
}
