import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { CustomerOrderStatus } from '../types/enums.js';

export interface ICustomerOrder extends Document {
  _id: Types.ObjectId;
  orderNumber: string;
  poolId: Types.ObjectId;
  communityId: Types.ObjectId;
  merchantId: Types.ObjectId;
  customerId: Types.ObjectId;
  addressId: Types.ObjectId;
  deliveryAddressSnapshot: {
    label: string;
    recipientName: string;
    phone: string;
    flatOrRoom: string;
    buildingOrBlock?: string;
    streetLine: string;
    city: string;
    pincode: string;
    deliveryInstructions?: string;
  };
  status: CustomerOrderStatus;
  subtotalPaise: number;
  taxPaise: number;
  discountPaise: number;
  deliveryFeePaise: number;
  totalPayablePaise: number;
  estimatedSavingsPaise: number;
  deliveryFeeRefundedPaise: number;
  countsTowardThreshold: boolean;
  notes?: string;
  cancelledReason?: string;
  paidAt?: Date;
  deliveredAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const customerOrderSchema = new Schema<ICustomerOrder>(
  {
    orderNumber: { type: String, required: true, unique: true, uppercase: true },
    poolId: { type: Schema.Types.ObjectId, ref: 'OrderPool', required: true },
    communityId: { type: Schema.Types.ObjectId, ref: 'Community', required: true },
    merchantId: { type: Schema.Types.ObjectId, ref: 'Merchant', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    addressId: { type: Schema.Types.ObjectId, ref: 'Address', required: true },
    deliveryAddressSnapshot: {
      label: { type: String, required: true },
      recipientName: { type: String, required: true },
      phone: { type: String, required: true },
      flatOrRoom: { type: String, required: true },
      buildingOrBlock: { type: String },
      streetLine: { type: String, required: true },
      city: { type: String, required: true },
      pincode: { type: String, required: true },
      deliveryInstructions: { type: String },
    },
    status: {
      type: String,
      enum: Object.values(CustomerOrderStatus),
      default: CustomerOrderStatus.PENDING_PAYMENT,
      required: true,
    },
    subtotalPaise: { type: Number, required: true, min: 1 },
    taxPaise: { type: Number, default: 0, min: 0 },
    discountPaise: { type: Number, default: 0, min: 0 },
    deliveryFeePaise: { type: Number, default: 0, min: 0 },
    totalPayablePaise: { type: Number, required: true, min: 1 },
    estimatedSavingsPaise: { type: Number, default: 0, min: 0 },
    deliveryFeeRefundedPaise: { type: Number, default: 0, min: 0 },
    countsTowardThreshold: { type: Boolean, default: false },
    notes: { type: String, trim: true, maxlength: 300 },
    cancelledReason: { type: String, trim: true },
    paidAt: { type: Date },
    deliveredAt: { type: Date },
  },
  { timestamps: true },
);

// Prevent duplicate active orders by the same customer in the same pool
customerOrderSchema.index(
  { poolId: 1, customerId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: {
        $in: [
          CustomerOrderStatus.PENDING_PAYMENT,
          CustomerOrderStatus.JOINED_POOL,
          CustomerOrderStatus.CONFIRMED,
          CustomerOrderStatus.PREPARING,
          CustomerOrderStatus.READY_FOR_PICKUP,
          CustomerOrderStatus.OUT_FOR_DELIVERY,
          CustomerOrderStatus.DELIVERED,
        ],
      },
    },
  },
);
customerOrderSchema.index({ customerId: 1, createdAt: -1 });
customerOrderSchema.index({ merchantId: 1, status: 1, createdAt: -1 });
customerOrderSchema.index({ poolId: 1, status: 1 });

export const CustomerOrderModel = mongoose.model<ICustomerOrder>(
  'CustomerOrder',
  customerOrderSchema,
);
