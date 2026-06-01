import {
  consumeEvents,
  publishEvent,
  EXCHANGES,
  QUEUES,
  ROUTING_KEYS,
  EventEnvelope,
  OrderCreatedPayload,
  InventoryReservedPayload,
  InventoryFailedPayload,
  logger,
} from '@shared/common';
import { Product } from '../models/Product';

/**
 * Inventory Event Consumer
 *
 * INTERVIEW INSIGHT — Saga Pattern (Choreography):
 * "This is step 2 of our order saga:
 *   1. Order created → event published
 *   2. Inventory service consumes it → reserves stock → publishes result
 *   3. Payment service consumes inventory.reserved → processes payment
 *   4. Notification service consumes final result → notifies user
 *
 * Each service only knows about its own step. If inventory fails,
 * it publishes inventory.failed and the order-service updates the
 * order status. No central orchestrator needed."
 *
 * INTERVIEW — Why atomic stock reservation?
 * "We use MongoDB's findOneAndUpdate with $gte check to atomically
 * decrement stock. This prevents race conditions where two orders
 * could reserve the last item simultaneously. The database guarantees
 * that only one will succeed."
 */
export async function startInventoryConsumer(): Promise<void> {
  await consumeEvents(
    EXCHANGES.ORDERS,
    QUEUES.INVENTORY_RESERVE,
    ROUTING_KEYS.ORDER_CREATED,
    async (event: EventEnvelope) => {
      const { order } = event.payload as OrderCreatedPayload;

      logger.info(`Processing inventory for order ${order._id}`, {
        correlationId: event.correlationId,
      });

      try {
        // Try to reserve stock for each item atomically
        for (const item of order.items) {
          const result = await Product.findOneAndUpdate(
            {
              _id: item.productId,
              stock: { $gte: item.quantity }, // Only if enough stock
            },
            {
              $inc: { stock: -item.quantity }, // Atomic decrement
            },
            { new: true }
          );

          if (!result) {
            // Not enough stock — publish failure and rollback previous items
            await rollbackReservations(order.items.slice(0, order.items.indexOf(item)));

            await publishEvent<InventoryFailedPayload>(
              EXCHANGES.INVENTORY,
              ROUTING_KEYS.INVENTORY_FAILED,
              {
                orderId: order._id!,
                reason: `Insufficient stock for product ${item.productId}`,
              },
              event.correlationId
            );
            return;
          }
        }

        // All items reserved successfully
        await publishEvent<InventoryReservedPayload>(
          EXCHANGES.INVENTORY,
          ROUTING_KEYS.INVENTORY_RESERVED,
          {
            orderId: order._id!,
            items: order.items,
          },
          event.correlationId
        );

        logger.info(`Inventory reserved for order ${order._id}`);
      } catch (err) {
        logger.error(`Inventory reservation failed for order ${order._id}`, {
          error: (err as Error).message,
        });
        throw err; // Will nack the message
      }
    }
  );

  logger.info('Inventory consumer started');
}

// Rollback previously reserved items if one fails
async function rollbackReservations(items: { productId: string; quantity: number }[]) {
  for (const item of items) {
    await Product.findByIdAndUpdate(item.productId, {
      $inc: { stock: item.quantity }, // Restore stock
    });
  }
}
