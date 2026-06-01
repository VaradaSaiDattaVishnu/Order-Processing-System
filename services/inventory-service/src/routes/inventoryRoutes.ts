import { Router, Request, Response } from 'express';
import { Product } from '../models/Product';

const router = Router();

// GET / — List all products with stock
router.get('/', async (_req: Request, res: Response) => {
  try {
    const products = await Product.find().sort({ name: 1 });
    res.json({ products });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch products' });
  }
});

// POST / — Add a new product (admin only — enforced at gateway)
router.post('/', async (req: Request, res: Response) => {
  try {
    const { name, sku, stock, price } = req.body;
    const product = await Product.create({ name, sku, stock, price });
    res.status(201).json({ product });
  } catch (err) {
    res.status(500).json({ error: 'Failed to create product' });
  }
});

// PUT /:id/stock — Update stock level
router.put('/:id/stock', async (req: Request, res: Response) => {
  try {
    const { stock } = req.body;
    const product = await Product.findByIdAndUpdate(
      req.params.id,
      { stock },
      { new: true }
    );
    if (!product) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    res.json({ product });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update stock' });
  }
});

export default router;
