import amqp from 'amqplib';
import {
  consumeEvents,
  publishEvent,
  getChannel,
  EXCHANGES,
  QUEUES,
  ROUTING_KEYS,
  EventEnvelope,
  InventoryReservedPayload,
  PaymentCompletedPayload,
  PaymentFailedPayload,
  PaymentStatus,
  logger,
} from '@shared/common';
import { Payment } from '../models/Payment';

const MAX_RETRIES = 3;

/**
 * Payment Event Consumer with Dead Letter Queue
 *
 * INTERVIEW INSIGHT — Dead Letter Queue Pattern:
 * "Here's how our DLQ works:
 *
 * 1. MAIN QUEUE (payment.process.queue):
 *    - Receives inventory.reserved events
 *    - If processing fails → message is nack'd (rejected)
 *    - Nack'd messages go to the Dead Letter Exchange (DLX)
 *
 * 2. DEAD LETTER QUEUE (payment.dlq):
 *    - Has a TTL of 30 seconds (message-ttl)
 *    - When TTL expires, message routes back to main queue for retry
 *    - This creates an automatic retry with backoff
 *
 * 3. PARKING LOT QUEUE (payment.parking.queue):
 *    - After MAX_RETRIES (3) attempts, message goes here
 *    - Requires manual review — these are permanently failed payments
 *    - Ops team gets alerted via the notification service
 *
 * KEY INSIGHT: We use RabbitMQ's x-death headers to track retry count.
 * When a message is dead-lettered, RabbitMQ adds an x-death array with
 * a 'count' field. This is more reliable than modifying the payload
 * because RabbitMQ nacks the original message bytes — any in-memory
 * payload changes are lost."
 */
export async function setupPaymentQueues(): Promise<void> {
  const ch = getChannel();

  // Set up the Dead Letter Exchange
  await ch.assertExchange('payment.dlx', 'direct', { durable: true });

  // DLQ: messages sit here for 30s then route back to main queue
  await ch.assertQueue(QUEUES.PAYMENT_DLQ, {
    durable: true,
    deadLetterExchange: EXCHANGES.INVENTORY,  // Routes back to main exchange
    deadLetterRoutingKey: ROUTING_KEYS.INVENTORY_RESERVED,
    messageTtl: 30000, // 30 seconds before retry
  });
  await ch.bindQueue(QUEUES.PAYMENT_DLQ, 'payment.dlx', 'payment.failed');

  // Parking lot: permanently failed messages for manual review
  await ch.assertQueue(QUEUES.PAYMENT_PARKING, { durable: true });

  logger.info('Payment DLQ infrastructure set up');
}

/**
 * Extract retry count from RabbitMQ's x-death headers.
 * Each time a message is dead-lettered, RabbitMQ increments the count.
 *
 * INTERVIEW: "Instead of tracking retries in the payload (which doesn't
 * survive nack — RabbitMQ re-sends original bytes), we use x-death headers
 * that RabbitMQ manages automatically. Much more reliable."
 */
function getRetryCount(msg: amqp.ConsumeMessage): number {
  const xDeath = msg.properties.headers?.['x-death'] as Array<{ count: number }> | undefined;
  if (!xDeath || !Array.isArray(xDeath) || xDeath.length === 0) {
    return 0;
  }
  // x-death is an array of records — sum up all counts
  let total = 0;
  for (const entry of xDeath) {
    total += Number(entry.count) || 0;
  }
  return total;
}

export async function startPaymentConsumer(): Promise<void> {
  await setupPaymentQueues();

  await consumeEvents(
    EXCHANGES.INVENTORY,
    QUEUES.PAYMENT_PROCESS,
    ROUTING_KEYS.INVENTORY_RESERVED,
    async (event: EventEnvelope, msg: amqp.ConsumeMessage) => {
      const { orderId, items } = event.payload as InventoryReservedPayload;

      // Calculate total amount from items
      const amount = items.reduce((sum, item) => sum + item.quantity * item.price, 0);

      // Read retry count from RabbitMQ's x-death header (set automatically on dead-letter)
      const retryCount = getRetryCount(msg);

      if (retryCount >= MAX_RETRIES) {
        // Too many retries — send to parking lot for manual review
        const ch = getChannel();
        ch.sendToQueue(
          QUEUES.PAYMENT_PARKING,
          Buffer.from(JSON.stringify(event)),
          { persistent: true }
        );

        await Payment.findOneAndUpdate(
          { orderId },
          { status: PaymentStatus.FAILED, retryCount },
          { upsert: true, new: true }
        );

        await publishEvent<PaymentFailedPayload>(
          EXCHANGES.PAYMENTS,
          ROUTING_KEYS.PAYMENT_FAILED,
          { orderId, reason: `Payment failed after ${MAX_RETRIES} retries — moved to parking lot` },
          event.correlationId
        );

        logger.warn(`Payment for order ${orderId} sent to parking lot after ${MAX_RETRIES} retries`);
        return;
      }

      logger.info(`Processing payment for order ${orderId} (attempt ${retryCount + 1}/${MAX_RETRIES})`);

      try {
        // ─── Simulated Payment Processing ────────────────
        // In production, this would call Stripe/PayPal API
        const paymentSuccess = simulatePayment(amount);

        if (!paymentSuccess) {
          throw new Error('Payment processor declined');
        }

        // Payment succeeded
        const payment = await Payment.findOneAndUpdate(
          { orderId },
          { amount, status: PaymentStatus.COMPLETED, retryCount },
          { upsert: true, new: true }
        );

        await publishEvent<PaymentCompletedPayload>(
          EXCHANGES.PAYMENTS,
          ROUTING_KEYS.PAYMENT_COMPLETED,
          {
            orderId,
            paymentId: payment._id.toString(),
            amount,
          },
          event.correlationId
        );

        logger.info(`Payment completed for order ${orderId}`);
      } catch (err) {
        logger.error(`Payment failed for order ${orderId}`, {
          error: (err as Error).message,
          attempt: retryCount + 1,
          maxRetries: MAX_RETRIES,
        });

        // Throw to trigger nack → DLQ → retry
        throw err;
      }
    },
    {
      deadLetterExchange: 'payment.dlx',
      deadLetterRoutingKey: 'payment.failed',
    }
  );

  logger.info('Payment consumer started with DLQ support');
}

/**
 * Simulated payment processing.
 * 90% success rate to demonstrate retry logic.
 *
 * INTERVIEW: "In production, this would be a Stripe API call.
 * We simulate failures to demonstrate the DLQ retry mechanism.
 * You can see messages flowing through the DLQ in the RabbitMQ
 * management UI at localhost:15672."
 */
function simulatePayment(amount: number): boolean {
  // Fail 10% of the time, or always fail for very large amounts (for demo)
  if (amount > 10000) return false; // Always fail large orders for demo
  return Math.random() > 0.1;
}
