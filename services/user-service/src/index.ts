import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { logger, errorHandler } from '@shared/common';
import userRoutes from './routes/userRoutes';

const PORT = process.env.PORT || 3001;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/orderprocessing';

const app = express();

app.use(cors());
app.use(express.json());

// Health check endpoint — used by Docker & Kubernetes
// INTERVIEW: "Every service exposes /health for the orchestrator.
// Liveness probes restart dead services. Readiness probes stop
// routing traffic to services that aren't ready yet."
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'user-service' });
});

app.use('/', userRoutes);

app.use(errorHandler);

async function start() {
  try {
    await mongoose.connect(MONGODB_URI);
    logger.info('Connected to MongoDB');

    app.listen(PORT, () => {
      logger.info(`User service running on port ${PORT}`);
    });
  } catch (err) {
    logger.error('Failed to start user service', { error: (err as Error).message });
    process.exit(1);
  }
}

start();
