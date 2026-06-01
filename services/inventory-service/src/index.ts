import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { logger, errorHandler, connectRabbitMQ } from '@shared/common';
import inventoryRoutes from './routes/inventoryRoutes';
import { startInventoryConsumer } from './services/inventoryConsumer';
import { Product } from './models/Product';

const PORT = process.env.PORT || 3003;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/orderprocessing';
const RABBITMQ_URI = process.env.RABBITMQ_URI || 'amqp://guest:guest@localhost:5672';

const app = express();

app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'inventory-service' });
});

app.use('/', inventoryRoutes);
app.use(errorHandler);

// Seed some demo products if none exist
async function seedProducts() {
  const count = await Product.countDocuments();
  if (count === 0) {
    await Product.insertMany([
      { name: 'Laptop', sku: 'LAPTOP-001', stock: 50, price: 999.99 },
      { name: 'Wireless Mouse', sku: 'MOUSE-001', stock: 200, price: 29.99 },
      { name: 'Mechanical Keyboard', sku: 'KB-001', stock: 100, price: 149.99 },
      { name: 'USB-C Hub', sku: 'HUB-001', stock: 150, price: 49.99 },
      { name: '4K Monitor', sku: 'MON-001', stock: 30, price: 599.99 },
    ]);
    logger.info('Seeded demo products');
  }
}

async function start() {
  try {
    await mongoose.connect(MONGODB_URI);
    logger.info('Connected to MongoDB');

    await seedProducts();

    await connectRabbitMQ(RABBITMQ_URI);
    await startInventoryConsumer();

    app.listen(PORT, () => {
      logger.info(`Inventory service running on port ${PORT}`);
    });
  } catch (err) {
    logger.error('Failed to start inventory service', { error: (err as Error).message });
    process.exit(1);
  }
}

start();
