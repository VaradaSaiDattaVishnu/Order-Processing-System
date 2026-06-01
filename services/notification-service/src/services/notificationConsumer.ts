import {
  consumeEvents,
  EXCHANGES,
  QUEUES,
  ROUTING_KEYS,
  EventEnvelope,
  PaymentCompletedPayload,
  PaymentFailedPayload,
  AnomalyDetectedPayload,
  logger,
} from '@shared/common';

/**
 * Notification Service — consumes terminal events and notifies users.
 *
 * INTERVIEW INSIGHT:
 * "The notification service is a pure consumer — it doesn't produce events
 * or have a database. It sits at the end of the event chain and handles
 * the 'side effects': emails, SMS, push notifications, Slack alerts.
 *
 * In production, this would integrate with SendGrid for email, Twilio
 * for SMS, etc. Here we log to demonstrate the event flow works end-to-end.
 *
 * This service can be scaled independently — during sales events, you might
 * have 10x more notifications than normal. With RabbitMQ, messages just
 * queue up and the service processes them at its own pace."
 */

// In-memory notification log (for the dashboard to query)
export const notificationLog: Array<{
  type: string;
  message: string;
  timestamp: string;
  correlationId: string;
}> = [];

function addNotification(type: string, message: string, correlationId: string) {
  const notification = {
    type,
    message,
    timestamp: new Date().toISOString(),
    correlationId,
  };
  notificationLog.unshift(notification); // Most recent first
  if (notificationLog.length > 100) notificationLog.pop(); // Keep last 100

  logger.info(`[NOTIFICATION] ${type}: ${message}`, { correlationId });
}

export async function startNotificationConsumers(): Promise<void> {
  // Listen for successful payments
  await consumeEvents(
    EXCHANGES.PAYMENTS,
    QUEUES.NOTIFICATION,
    'payment.*',
    async (event: EventEnvelope) => {
      if (event.type === ROUTING_KEYS.PAYMENT_COMPLETED) {
        const payload = event.payload as PaymentCompletedPayload;
        addNotification(
          'ORDER_CONFIRMED',
          `Order ${payload.orderId} confirmed! Payment of $${payload.amount.toFixed(2)} received.`,
          event.correlationId
        );
        // In production: send confirmation email to user
      } else if (event.type === ROUTING_KEYS.PAYMENT_FAILED) {
        const payload = event.payload as PaymentFailedPayload;
        addNotification(
          'PAYMENT_FAILED',
          `Order ${payload.orderId} payment failed: ${payload.reason}`,
          event.correlationId
        );
        // In production: send failure email + alert ops team
      }
    }
  );

  // Listen for anomaly detections
  await consumeEvents(
    EXCHANGES.NOTIFICATIONS,
    'notification.anomaly.queue',
    ROUTING_KEYS.ANOMALY_DETECTED,
    async (event: EventEnvelope) => {
      const payload = event.payload as AnomalyDetectedPayload;
      addNotification(
        'ANOMALY_ALERT',
        `Order ${payload.orderId} flagged! Score: ${payload.score.toFixed(3)}. Reasons: ${payload.reasons.join(', ')}`,
        event.correlationId
      );
      // In production: alert fraud team via Slack/PagerDuty
    }
  );

  logger.info('Notification consumers started');
}
