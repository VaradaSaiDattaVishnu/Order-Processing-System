import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { logger, errorHandler, connectRabbitMQ } from '@shared/common';
import orderRoutes from './routes/orderRoutes';
import { startOrderEventConsumers } from './services/orderEventConsumer';

const PORT = process.env.PORT || 3002;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/orderprocessing';
const RABBITMQ_URI = process.env.RABBITMQ_URI || 'amqp://guest:guest@localhost:5672';

const app = express();

app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'order-service' });
});

app.use('/', orderRoutes);
app.use(errorHandler);

async function start() {
  try {
    await mongoose.connect(MONGODB_URI);
    logger.info('Connected to MongoDB');

    await connectRabbitMQ(RABBITMQ_URI);
    logger.info('Connected to RabbitMQ');

    // Start consuming events from other services
    await startOrderEventConsumers();

    app.listen(PORT, () => {
      logger.info(`Order service running on port ${PORT}`);
    });
  } catch (err) {
    logger.error('Failed to start order service', { error: (err as Error).message });
    process.exit(1);
  }
}

start();
