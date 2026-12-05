import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { PoolStatus } from '../types/enums.js';

export interface IOrderPool extends Document {
  _id: Types.ObjectId;
  poolCode: string;
  communityId: Types.ObjectId;
  merchantId: Types.ObjectId;
  creatorUserId: Types.ObjectId;
  status: PoolStatus;
  minThresholdPaise: number;
  confirmedAmountPaise: number; // ONLY paid/confirmed customer sub-orders count here
  pendingAmountPaise: number; // unpaid/awaiting payment sub-orders for transparency
  participantCount: number; // confirmed participants count
  participantUserIds: Types.ObjectId[]; // confirmed unique participants
  maxParticipants: number;
  baseDeliveryFeePaise: number;
  pooledDeliveryFeePaise: number;
  deliveryEligible: boolean;
  openedAt: Date;
  closesAt: Date;
  paymentCutoffAt: Date;
  deliveryWindowStart?: Date;
  deliveryWindowEnd?: Date;
  thresholdReachedAt?: Date;
  confirmedAt?: Date;
  completedAt?: Date;
  cancelledReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const orderPoolSchema = new Schema<IOrderPool>(
  {
    poolCode: { type: String, required: true, unique: true, uppercase: true, trim: true },
    communityId: { type: Schema.Types.ObjectId, ref: 'Community', required: true },
    merchantId: { type: Schema.Types.ObjectId, ref: 'Merchant', required: true },
    creatorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: {
      type: String,
      enum: Object.values(PoolStatus),
      default: PoolStatus.OPEN,
      required: true,
    },
    minThresholdPaise: { type: Number, required: true, min: 1000 },
    confirmedAmountPaise: { type: Number, default: 0, min: 0 },
    pendingAmountPaise: { type: Number, default: 0, min: 0 },
    participantCount: { type: Number, default: 0, min: 0 },
    participantUserIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    maxParticipants: { type: Number, required: true, default: 20, min: 2 },
    baseDeliveryFeePaise: { type: Number, required: true, default: 3000, min: 0 },
    pooledDeliveryFeePaise: { type: Number, required: true, default: 0, min: 0 },
    deliveryEligible: { type: Boolean, default: false },
    openedAt: { type: Date, required: true, default: () => new Date() },
    closesAt: { type: Date, required: true },
    paymentCutoffAt: { type: Date, required: true },
    deliveryWindowStart: { type: Date },
    deliveryWindowEnd: { type: Date },
    thresholdReachedAt: { type: Date },
    confirmedAt: { type: Date },
    completedAt: { type: Date },
    cancelledReason: { type: String, trim: true },
  },
  { timestamps: true },
);

orderPoolSchema.index({ communityId: 1, merchantId: 1, status: 1, closesAt: 1 });
orderPoolSchema.index({ merchantId: 1, status: 1, createdAt: -1 });
orderPoolSchema.index({ status: 1, closesAt: 1 });

export const OrderPoolModel = mongoose.model<IOrderPool>('OrderPool', orderPoolSchema);
