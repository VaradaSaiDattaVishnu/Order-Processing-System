import {
  consumeEvents,
  EXCHANGES,
  QUEUES,
  ROUTING_KEYS,
  EventEnvelope,
  InventoryReservedPayload,
  InventoryFailedPayload,
  PaymentCompletedPayload,
  PaymentFailedPayload,
  AnomalyDetectedPayload,
  OrderStatus,
  logger,
} from '@shared/common';
import { Order } from '../models/Order';

/**
 * Order Event Consumer
 *
 * INTERVIEW: "The order-service also CONSUMES events from other services
 * to update the order status. When inventory is reserved, payment completes,
 * or an anomaly is detected, the order status is updated accordingly.
 * This keeps the order as the single source of truth for its current state."
 *
 * "This is the Saga pattern (choreography-based). Each service publishes
 * events, and other services react. No central orchestrator — each service
 * knows what to do when it receives an event. If payment fails, we publish
 * a failure event and the inventory-service can release the reserved stock."
 */
export async function startOrderEventConsumers(): Promise<void> {
  // Listen for inventory results
  await consumeEvents(
    EXCHANGES.INVENTORY,
    QUEUES.INVENTORY_RESULT,
    'inventory.*',  // Wildcard: matches inventory.reserved AND inventory.failed
    async (event: EventEnvelope) => {
      if (event.type === ROUTING_KEYS.INVENTORY_RESERVED) {
        const payload = event.payload as InventoryReservedPayload;
        await Order.findByIdAndUpdate(payload.orderId, {
          status: OrderStatus.INVENTORY_RESERVED,
        });
        logger.info(`Order ${payload.orderId} → inventory reserved`);
      } else if (event.type === ROUTING_KEYS.INVENTORY_FAILED) {
        const payload = event.payload as InventoryFailedPayload;
        await Order.findByIdAndUpdate(payload.orderId, {
          status: OrderStatus.INVENTORY_FAILED,
        });
        logger.info(`Order ${payload.orderId} → inventory failed: ${payload.reason}`);
      }
    }
  );

  // Listen for payment results
  await consumeEvents(
    EXCHANGES.PAYMENTS,
    QUEUES.PAYMENT_RESULT,
    'payment.*',
    async (event: EventEnvelope) => {
      if (event.type === ROUTING_KEYS.PAYMENT_COMPLETED) {
        const payload = event.payload as PaymentCompletedPayload;
        await Order.findByIdAndUpdate(payload.orderId, {
          status: OrderStatus.COMPLETED,
        });
        logger.info(`Order ${payload.orderId} → payment completed`);
      } else if (event.type === ROUTING_KEYS.PAYMENT_FAILED) {
        const payload = event.payload as PaymentFailedPayload;
        await Order.findByIdAndUpdate(payload.orderId, {
          status: OrderStatus.PAYMENT_FAILED,
        });
        logger.info(`Order ${payload.orderId} → payment failed: ${payload.reason}`);
      }
    }
  );

  // Listen for anomaly detection flags
  await consumeEvents(
    EXCHANGES.NOTIFICATIONS,
    'order.anomaly.queue',
    ROUTING_KEYS.ANOMALY_DETECTED,
    async (event: EventEnvelope) => {
      const payload = event.payload as AnomalyDetectedPayload;
      await Order.findByIdAndUpdate(payload.orderId, {
        status: OrderStatus.FLAGGED,
        anomalyScore: payload.score,
        anomalyReasons: payload.reasons,
        anomalyModelVersion: payload.modelVersion,
      });
      logger.info(`Order ${payload.orderId} → FLAGGED (score: ${payload.score})`);
    }
  );

  logger.info('Order event consumers started');
}
