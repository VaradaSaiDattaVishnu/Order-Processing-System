import mongoose, { Schema, Document } from 'mongoose';
import { IPayment, PaymentStatus } from '@shared/common';

export interface PaymentDocument extends Omit<IPayment, '_id'>, Document {}

const PaymentSchema = new Schema<PaymentDocument>(
  {
    orderId: { type: String, required: true, index: true },
    amount: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: Object.values(PaymentStatus),
      default: PaymentStatus.PENDING,
    },
    retryCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const Payment = mongoose.model<PaymentDocument>('Payment', PaymentSchema);
