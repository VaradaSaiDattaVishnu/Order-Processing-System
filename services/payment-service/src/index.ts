import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { logger, errorHandler, connectRabbitMQ } from '@shared/common';
import paymentRoutes from './routes/paymentRoutes';
import { startPaymentConsumer } from './services/paymentConsumer';

const PORT = process.env.PORT || 3004;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/orderprocessing';
const RABBITMQ_URI = process.env.RABBITMQ_URI || 'amqp://guest:guest@localhost:5672';

const app = express();

app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'payment-service' });
});

app.use('/', paymentRoutes);
app.use(errorHandler);

async function start() {
  try {
    await mongoose.connect(MONGODB_URI);
    logger.info('Connected to MongoDB');

    await connectRabbitMQ(RABBITMQ_URI);
    await startPaymentConsumer();

    app.listen(PORT, () => {
      logger.info(`Payment service running on port ${PORT}`);
    });
  } catch (err) {
    logger.error('Failed to start payment service', { error: (err as Error).message });
    process.exit(1);
  }
}

start();
