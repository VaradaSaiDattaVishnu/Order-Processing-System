import express from 'express';
import cors from 'cors';
import { logger, errorHandler, connectRabbitMQ } from '@shared/common';
import { startNotificationConsumers, notificationLog } from './services/notificationConsumer';

const PORT = process.env.PORT || 3005;
const RABBITMQ_URI = process.env.RABBITMQ_URI || 'amqp://guest:guest@localhost:5672';

const app = express();

app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'notification-service' });
});

// Endpoint for the dashboard to fetch recent notifications
app.get('/notifications', (_req, res) => {
  res.json({ notifications: notificationLog });
});

app.use(errorHandler);

async function start() {
  try {
    await connectRabbitMQ(RABBITMQ_URI);
    await startNotificationConsumers();

    app.listen(PORT, () => {
      logger.info(`Notification service running on port ${PORT}`);
    });
  } catch (err) {
    logger.error('Failed to start notification service', { error: (err as Error).message });
    process.exit(1);
  }
}

start();
