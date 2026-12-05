import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { PaymentStatus } from '../types/enums.js';

export interface IPayment extends Document {
  _id: Types.ObjectId;
  customerOrderId: Types.ObjectId;
  poolId: Types.ObjectId;
  customerId: Types.ObjectId;
  merchantId: Types.ObjectId;
  gateway: 'RAZORPAY';
  razorpayOrderId: string;
  razorpayPaymentId?: string;
  razorpaySignature?: string;
  amountPaise: number;
  currency: 'INR';
  status: PaymentStatus;
  method?: string;
  failureReason?: string;
  processedWebhookEventIds: string[];
  capturedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const paymentSchema = new Schema<IPayment>(
  {
    customerOrderId: { type: Schema.Types.ObjectId, ref: 'CustomerOrder', required: true },
    poolId: { type: Schema.Types.ObjectId, ref: 'OrderPool', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    merchantId: { type: Schema.Types.ObjectId, ref: 'Merchant', required: true },
    gateway: { type: String, enum: ['RAZORPAY'], default: 'RAZORPAY', required: true },
    razorpayOrderId: { type: String, required: true, unique: true },
    razorpayPaymentId: { type: String, sparse: true, unique: true },
    razorpaySignature: { type: String },
    amountPaise: { type: Number, required: true, min: 100 },
    currency: { type: String, enum: ['INR'], default: 'INR' },
    status: {
      type: String,
      enum: Object.values(PaymentStatus),
      default: PaymentStatus.CREATED,
      required: true,
    },
    method: { type: String },
    failureReason: { type: String },
    processedWebhookEventIds: { type: [String], default: [] },
    capturedAt: { type: Date },
  },
  { timestamps: true },
);

paymentSchema.index({ customerId: 1, createdAt: -1 });
paymentSchema.index({ customerOrderId: 1 });
paymentSchema.index({ poolId: 1, status: 1 });
paymentSchema.index({ processedWebhookEventIds: 1 });

export const PaymentModel = mongoose.model<IPayment>('Payment', paymentSchema);
