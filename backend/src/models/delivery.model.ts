import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { DeliveryStatus } from '../types/enums.js';

export interface IDelivery extends Document {
  _id: Types.ObjectId;
  poolId: Types.ObjectId;
  communityId: Types.ObjectId;
  merchantId: Types.ObjectId;
  deliveryPartnerId?: Types.ObjectId;
  status: DeliveryStatus;
  pickupOtp?: string;
  dropOffNotes?: string;
  estimatedArrivalAt?: Date;
  assignedAt?: Date;
  pickedUpAt?: Date;
  deliveredAt?: Date;
  trackingEvents: Array<{
    status: DeliveryStatus;
    note: string;
    timestamp: Date;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const deliverySchema = new Schema<IDelivery>(
  {
    poolId: { type: Schema.Types.ObjectId, ref: 'OrderPool', required: true, unique: true },
    communityId: { type: Schema.Types.ObjectId, ref: 'Community', required: true },
    merchantId: { type: Schema.Types.ObjectId, ref: 'Merchant', required: true },
    deliveryPartnerId: { type: Schema.Types.ObjectId, ref: 'User' },
    status: {
      type: String,
      enum: Object.values(DeliveryStatus),
      default: DeliveryStatus.UNASSIGNED,
      required: true,
    },
    pickupOtp: { type: String },
    dropOffNotes: { type: String, trim: true },
    estimatedArrivalAt: { type: Date },
    assignedAt: { type: Date },
    pickedUpAt: { type: Date },
    deliveredAt: { type: Date },
    trackingEvents: {
      type: [
        {
          status: { type: String, enum: Object.values(DeliveryStatus), required: true },
          note: { type: String, required: true },
          timestamp: { type: Date, default: () => new Date() },
        },
      ],
      default: [],
    },
  },
  { timestamps: true },
);

deliverySchema.index({ deliveryPartnerId: 1, status: 1 });
deliverySchema.index({ communityId: 1, status: 1 });

export const DeliveryModel = mongoose.model<IDelivery>('Delivery', deliverySchema);
