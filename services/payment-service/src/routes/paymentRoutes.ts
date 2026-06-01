import { Router, Request, Response } from 'express';
import { Payment } from '../models/Payment';

const router = Router();

// GET / — List all payments
router.get('/', async (_req: Request, res: Response) => {
  try {
    const payments = await Payment.find().sort({ createdAt: -1 }).limit(50);
    res.json({ payments });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch payments' });
  }
});

// GET /:orderId — Get payment for a specific order
router.get('/:orderId', async (req: Request, res: Response) => {
  try {
    const payment = await Payment.findOne({ orderId: req.params.orderId });
    if (!payment) {
      res.status(404).json({ error: 'Payment not found' });
      return;
    }
    res.json({ payment });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch payment' });
  }
});

export default router;
