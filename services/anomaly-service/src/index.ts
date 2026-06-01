import express from 'express';
import cors from 'cors';
import { logger, errorHandler, connectRabbitMQ } from '@shared/common';
import { startAnomalyConsumer } from './services/anomalyConsumer';
import { pingMlService } from './services/mlClient';

const PORT = process.env.PORT || 3006;
const RABBITMQ_URI = process.env.RABBITMQ_URI || 'amqp://guest:guest@localhost:5672';

const app = express();

app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'anomaly-service' });
});

app.use(errorHandler);

async function start() {
  try {
    // Informative-only: the ML service may still be warming up. Scoring fails
    // open at runtime, so we don't block startup on it.
    const mlReady = await pingMlService();
    logger.info(`ML service reachable: ${mlReady}`);

    await connectRabbitMQ(RABBITMQ_URI);
    await startAnomalyConsumer();

    app.listen(PORT, () => {
      logger.info(`Anomaly detection service running on port ${PORT}`);
    });
  } catch (err) {
    logger.error('Failed to start anomaly service', { error: (err as Error).message });
    process.exit(1);
  }
}

start();
