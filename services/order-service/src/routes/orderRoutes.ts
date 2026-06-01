import { Router, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { Order } from '../models/Order';
import {
  OrderStatus,
  EXCHANGES,
  ROUTING_KEYS,
  publishEvent,
  OrderCreatedPayload,
} from '@shared/common';

const router = Router();

/**
 * POST / — Create a new order
 *
 * INTERVIEW: "When an order is created, we save it to MongoDB AND publish
 * an event to RabbitMQ. The order-service doesn't call the inventory-service
 * directly — it just announces 'an order was created' and moves on. This is
 * the publish-subscribe pattern. Any service can subscribe to this event
 * without the order-service knowing about it."
 *
 * "The correlationId is generated here and flows through every event in the
 * chain. If something goes wrong in payment-service, we can trace back to
 * the original order using this ID."
 */
router.post('/', async (req: Request, res: Response) => {
  try {
    const userId = req.headers['x-user-id'] as string;
    if (!userId) {
      res.status(401).json({ error: 'User ID required' });
      return;
    }

    const { items } = req.body;

    if (!items || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Order must contain at least one item' });
      return;
    }

    const totalAmount = items.reduce(
      (sum: number, item: { quantity: number; price: number }) =>
        sum + item.quantity * item.price,
      0
    );

    const correlationId = uuidv4();

    const order = await Order.create({
      userId,
      items,
      totalAmount,
      status: OrderStatus.PENDING,
      correlationId,
    });

    // Publish event — this kicks off the entire event-driven workflow
    await publishEvent<OrderCreatedPayload>(
      EXCHANGES.ORDERS,
      ROUTING_KEYS.ORDER_CREATED,
      { order: { ...order.toObject(), _id: order._id.toString() } },
      correlationId
    );

    res.status(201).json({ order });
  } catch (err) {
    res.status(500).json({ error: 'Failed to create order' });
  }
});

/**
 * GET / — Get all orders (for the authenticated user)
 */
router.get('/', async (req: Request, res: Response) => {
  try {
    const userId = req.headers['x-user-id'] as string;
    const role = req.headers['x-user-role'] as string;

    // Admins see all orders, users see only their own
    const filter = role === 'admin' ? {} : { userId };
    const orders = await Order.find(filter).sort({ createdAt: -1 }).limit(50);

    res.json({ orders });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch orders' });
  }
});

/**
 * GET /:id — Get a specific order
 */
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    res.json({ order });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch order' });
  }
});

export default router;
