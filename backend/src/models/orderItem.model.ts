import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface IOrderItem extends Document {
  _id: Types.ObjectId;
  customerOrderId: Types.ObjectId;
  poolId: Types.ObjectId;
  merchantId: Types.ObjectId;
  customerId: Types.ObjectId;
  productId: Types.ObjectId;
  variationId?: string;
  variationLabel?: string;
  productName: string;
  unitPricePaise: number;
  quantity: number;
  gstRateBps: number;
  taxPaise: number;
  lineTotalPaise: number;
  imageUrl?: string;
  createdAt: Date;
  updatedAt: Date;
}

const orderItemSchema = new Schema<IOrderItem>(
  {
    customerOrderId: { type: Schema.Types.ObjectId, ref: 'CustomerOrder', required: true },
    poolId: { type: Schema.Types.ObjectId, ref: 'OrderPool', required: true },
    merchantId: { type: Schema.Types.ObjectId, ref: 'Merchant', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    variationId: { type: String },
    variationLabel: { type: String },
    productName: { type: String, required: true },
    unitPricePaise: { type: Number, required: true, min: 1 },
    quantity: { type: Number, required: true, min: 1 },
    gstRateBps: { type: Number, default: 0, min: 0 },
    taxPaise: { type: Number, default: 0, min: 0 },
    lineTotalPaise: { type: Number, required: true, min: 1 },
    imageUrl: { type: String },
  },
  { timestamps: true },
);

orderItemSchema.index({ customerOrderId: 1 });
orderItemSchema.index({ poolId: 1, productId: 1 });

export const OrderItemModel = mongoose.model<IOrderItem>('OrderItem', orderItemSchema);
