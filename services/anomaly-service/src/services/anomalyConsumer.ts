import {
  consumeEvents,
  publishEvent,
  EXCHANGES,
  QUEUES,
  ROUTING_KEYS,
  EventEnvelope,
  OrderCreatedPayload,
  AnomalyDetectedPayload,
  logger,
} from '@shared/common';
import { scoreOrder } from './mlClient';

/**
 * Anomaly Detection Consumer
 *
 * Consumes every `order.created` event in parallel with the inventory service,
 * delegates scoring to the ML microservice, and — when the model flags the
 * order — publishes an `anomaly.detected` event carrying the calibrated score
 * AND the explainable top factors behind it.
 *
 * Event-driven design pays off here: we added rich, real ML scoring without
 * touching the order-service at all. It just subscribes to an existing event
 * (Open/Closed Principle).
 */
export async function startAnomalyConsumer(): Promise<void> {
  await consumeEvents(
    EXCHANGES.ORDERS,
    QUEUES.ANOMALY_DETECTION,
    ROUTING_KEYS.ORDER_CREATED,
    async (event: EventEnvelope) => {
      const { order } = event.payload as OrderCreatedPayload;

      logger.info(`Scoring order ${order._id} for anomalies`, {
        correlationId: event.correlationId,
      });

      const result = await scoreOrder({
        orderId: order._id!,
        userId: order.userId,
        totalAmount: order.totalAmount,
        items: order.items,
        createdAt:
          order.createdAt instanceof Date
            ? order.createdAt.toISOString()
            : (order.createdAt as unknown as string | undefined),
      });

      // Fail open: a scoring outage must never block the order pipeline.
      if (!result) {
        logger.warn(`Skipping anomaly flag for order ${order._id} — ML service unavailable`, {
          correlationId: event.correlationId,
        });
        return;
      }

      logger.info(`Anomaly score for order ${order._id}: ${result.score.toFixed(3)}`, {
        isAnomaly: result.is_anomaly,
        modelVersion: result.model_version,
        coldStart: result.cold_start,
        correlationId: event.correlationId,
      });

      if (result.is_anomaly) {
        logger.warn(`ANOMALY DETECTED: Order ${order._id} scored ${result.score.toFixed(3)}`, {
          reasons: result.reasons,
          correlationId: event.correlationId,
        });

        await publishEvent<AnomalyDetectedPayload>(
          EXCHANGES.NOTIFICATIONS,
          ROUTING_KEYS.ANOMALY_DETECTED,
          {
            orderId: order._id!,
            score: result.score,
            reasons: result.reasons,
            topFactors: result.top_factors,
            modelVersion: result.model_version,
            coldStart: result.cold_start,
          },
          event.correlationId
        );
      }
    }
  );

  logger.info('Anomaly detection consumer started');
}
