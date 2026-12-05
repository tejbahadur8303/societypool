import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { RefundStatus } from '../types/enums.js';

export interface IRefund extends Document {
  _id: Types.ObjectId;
  paymentId: Types.ObjectId;
  customerOrderId: Types.ObjectId;
  customerId: Types.ObjectId;
  poolId: Types.ObjectId;
  amountPaise: number;
  reason: string;
  razorpayRefundId?: string;
  status: RefundStatus;
  initiatedBy?: Types.ObjectId;
  processedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const refundSchema = new Schema<IRefund>(
  {
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', required: true },
    customerOrderId: { type: Schema.Types.ObjectId, ref: 'CustomerOrder', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    poolId: { type: Schema.Types.ObjectId, ref: 'OrderPool', required: true },
    amountPaise: { type: Number, required: true, min: 1 },
    reason: { type: String, required: true, trim: true },
    razorpayRefundId: { type: String, sparse: true, unique: true },
    status: {
      type: String,
      enum: Object.values(RefundStatus),
      default: RefundStatus.INITIATED,
      required: true,
    },
    initiatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    processedAt: { type: Date },
  },
  { timestamps: true },
);

refundSchema.index({ customerId: 1, createdAt: -1 });
refundSchema.index({ status: 1, createdAt: -1 });
refundSchema.index({ paymentId: 1 });

export const RefundModel = mongoose.model<IRefund>('Refund', refundSchema);
