import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface ICartItem {
  productId: Types.ObjectId;
  variationId?: string;
  variationLabel?: string;
  productName: string;
  unitPricePaise: number;
  gstRateBps: number;
  quantity: number;
  imageUrl?: string;
}

export interface ICart extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  communityId?: Types.ObjectId;
  merchantId?: Types.ObjectId;
  items: ICartItem[];
  updatedAt: Date;
  createdAt: Date;
}

const cartItemSchema = new Schema<ICartItem>(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    variationId: { type: String },
    variationLabel: { type: String },
    productName: { type: String, required: true },
    unitPricePaise: { type: Number, required: true, min: 1 },
    gstRateBps: { type: Number, default: 0, min: 0 },
    quantity: { type: Number, required: true, min: 1, max: 99 },
    imageUrl: { type: String },
  },
  { _id: false },
);

const cartSchema = new Schema<ICart>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    communityId: { type: Schema.Types.ObjectId, ref: 'Community' },
    merchantId: { type: Schema.Types.ObjectId, ref: 'Merchant' },
    items: { type: [cartItemSchema], default: [] },
  },
  { timestamps: true },
);

export const CartModel = mongoose.model<ICart>('Cart', cartSchema);
