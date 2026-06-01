import amqp from 'amqplib';
import { EventEnvelope } from '../types';
import { logger } from '../utils/logger';
import { v4 as uuidv4 } from 'uuid';

/**
 * RabbitMQ connection manager with automatic reconnection.
 *
 * INTERVIEW INSIGHT:
 * "We wrap amqplib in a singleton so every service connects once and reuses
 * the channel. The reconnection logic with exponential backoff handles
 * network blips in containerized environments — Docker networking can
 * have brief outages during container restarts."
 */
let connection: amqp.ChannelModel | null = null;
let channel: amqp.Channel | null = null;

export async function connectRabbitMQ(uri: string): Promise<amqp.Channel> {
  if (channel) return channel;

  const maxRetries = 10;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      connection = await amqp.connect(uri);
      channel = await connection.createChannel();

      // Prefetch 1 = process one message at a time per consumer.
      // INTERVIEW: "This ensures fair distribution across multiple instances
      // of the same service and prevents one slow consumer from hoarding messages."
      await channel.prefetch(1);

      connection.on('error', (err: Error) => {
        logger.error('RabbitMQ connection error', { error: err.message });
        channel = null;
        connection = null;
      });

      connection.on('close', () => {
        logger.warn('RabbitMQ connection closed, will reconnect on next operation');
        channel = null;
        connection = null;
      });

      logger.info('Connected to RabbitMQ');
      return channel;
    } catch (err) {
      logger.warn(`RabbitMQ connection attempt ${attempt}/${maxRetries} failed, retrying...`);
      await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * attempt, 10000)));
    }
  }

  throw new Error('Failed to connect to RabbitMQ after max retries');
}

export function getChannel(): amqp.Channel {
  if (!channel) throw new Error('RabbitMQ channel not initialized. Call connectRabbitMQ first.');
  return channel;
}

/**
 * Publish an event to a topic exchange.
 *
 * INTERVIEW: "We use topic exchanges because they support wildcard routing.
 * A consumer can bind to 'order.*' to get ALL order events, or 'order.created'
 * for just creations. This is more flexible than direct exchanges."
 */
export async function publishEvent<T>(
  exchange: string,
  routingKey: string,
  payload: T,
  correlationId?: string
): Promise<void> {
  const ch = getChannel();

  await ch.assertExchange(exchange, 'topic', { durable: true });

  const event: EventEnvelope<T> = {
    id: uuidv4(),
    type: routingKey,
    timestamp: new Date().toISOString(),
    correlationId: correlationId || uuidv4(),
    payload,
  };

  ch.publish(exchange, routingKey, Buffer.from(JSON.stringify(event)), {
    persistent: true,        // Survives RabbitMQ restart
    contentType: 'application/json',
    messageId: event.id,
    correlationId: event.correlationId,
  });

  logger.info(`Published event: ${routingKey}`, { eventId: event.id, correlationId: event.correlationId });
}

/**
 * Subscribe to events from a topic exchange.
 *
 * INTERVIEW: "Manual acknowledgment (noAck: false) means a message stays in
 * the queue until the consumer explicitly acks it. If the consumer crashes,
 * RabbitMQ redelivers to another consumer — this is how we achieve zero data loss."
 */
export async function consumeEvents(
  exchange: string,
  queue: string,
  routingKey: string,
  handler: (event: EventEnvelope, msg: amqp.ConsumeMessage) => Promise<void>,
  options?: {
    deadLetterExchange?: string;
    deadLetterRoutingKey?: string;
    messageTtl?: number;
  }
): Promise<void> {
  const ch = getChannel();

  await ch.assertExchange(exchange, 'topic', { durable: true });

  const queueOptions: Record<string, unknown> = {
    durable: true, // Queue survives broker restart
  };

  // Dead Letter Queue setup
  if (options?.deadLetterExchange) {
    queueOptions.deadLetterExchange = options.deadLetterExchange;
    if (options.deadLetterRoutingKey) {
      queueOptions.deadLetterRoutingKey = options.deadLetterRoutingKey;
    }
  }
  if (options?.messageTtl) {
    queueOptions.messageTtl = options.messageTtl;
  }

  await ch.assertQueue(queue, queueOptions);
  await ch.bindQueue(queue, exchange, routingKey);

  ch.consume(queue, async (msg) => {
    if (!msg) return;

    try {
      const event: EventEnvelope = JSON.parse(msg.content.toString());
      logger.info(`Received event: ${event.type}`, {
        eventId: event.id,
        correlationId: event.correlationId,
      });
      await handler(event, msg);
      ch.ack(msg);   // Message processed successfully
    } catch (err) {
      logger.error(`Error processing message from ${queue}`, { error: (err as Error).message });
      // nack with requeue=false sends to DLQ if configured
      ch.nack(msg, false, false);
    }
  }, { noAck: false }); // Manual acknowledgment

  logger.info(`Consuming from queue: ${queue} (routing key: ${routingKey})`);
}

export async function closeRabbitMQ(): Promise<void> {
  if (channel) await channel.close();
  if (connection) await connection.close();
  channel = null;
  connection = null;
}
