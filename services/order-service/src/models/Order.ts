import mongoose, { Schema, Document } from 'mongoose';
import { IOrder, OrderStatus } from '@shared/common';

export interface OrderDocument extends Omit<IOrder, '_id'>, Document {}

/**
 * Order Model
 *
 * INTERVIEW: "The order document contains nested items as an array —
 * this is where MongoDB shines. In a relational DB, you'd need a
 * separate order_items table with a foreign key. With MongoDB, the
 * order and its items are one atomic document — reads are fast
 * (no joins) and writes are atomic at the document level."
 */
const OrderSchema = new Schema<OrderDocument>(
  {
    userId: {
      type: String,
      required: true,
      index: true,  // Frequent query: "get all orders for a user"
    },
    items: [
      {
        productId: { type: String, required: true },
        name: { type: String, required: true },
        quantity: { type: Number, required: true, min: 1 },
        price: { type: Number, required: true, min: 0 },
      },
    ],
    totalAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    status: {
      type: String,
      enum: Object.values(OrderStatus),
      default: OrderStatus.PENDING,
      index: true,  // Frequent query: "get all pending orders"
    },
    correlationId: {
      type: String,
      required: true,
      index: true,  // For tracing across services
    },
    // ── Anomaly detection (populated when the ML model flags an order) ──
    anomalyScore: { type: Number },
    anomalyReasons: { type: [String], default: undefined },
    anomalyModelVersion: { type: String },
  },
  {
    timestamps: true,
  }
);

export const Order = mongoose.model<OrderDocument>('Order', OrderSchema);
