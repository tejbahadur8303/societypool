import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface IProductVariation {
  variationId: string;
  label: string; // e.g., "500 ml", "1 Litre"
  pricePaise: number;
  mrpPaise?: number;
  stockQuantity: number;
  isAvailable: boolean;
}

export interface IProduct extends Document {
  _id: Types.ObjectId;
  merchantId: Types.ObjectId;
  categoryId?: Types.ObjectId;
  categoryName: string;
  name: string;
  slug: string;
  description: string;
  imageUrl: string;
  unitLabel: string; // e.g., "500 ml", "1 kg", "Pack of 6"
  pricePaise: number;
  mrpPaise?: number;
  gstRateBps: number; // e.g., 500 = 5%, 0 = exempt
  stockQuantity: number;
  isAvailable: boolean;
  isDailyEssential: boolean;
  isFeaturedOffer: boolean;
  variations: IProductVariation[];
  tags: string[];
  createdAt: Date;
  updatedAt: Date;
}

const variationSchema = new Schema<IProductVariation>(
  {
    variationId: { type: String, required: true },
    label: { type: String, required: true, trim: true },
    pricePaise: { type: Number, required: true, min: 0 },
    mrpPaise: { type: Number, min: 0 },
    stockQuantity: { type: Number, required: true, default: 0, min: 0 },
    isAvailable: { type: Boolean, default: true },
  },
  { _id: false },
);

const productSchema = new Schema<IProduct>(
  {
    merchantId: { type: Schema.Types.ObjectId, ref: 'Merchant', required: true },
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category' },
    categoryName: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    slug: { type: String, required: true, lowercase: true, trim: true },
    description: { type: String, default: '', trim: true, maxlength: 800 },
    imageUrl: { type: String, default: '', trim: true },
    unitLabel: { type: String, default: '1 unit', trim: true },
    pricePaise: { type: Number, required: true, min: 1 },
    mrpPaise: { type: Number, min: 1 },
    gstRateBps: { type: Number, default: 0, min: 0, max: 2800 },
    stockQuantity: { type: Number, required: true, default: 50, min: 0 },
    isAvailable: { type: Boolean, default: true },
    isDailyEssential: { type: Boolean, default: false },
    isFeaturedOffer: { type: Boolean, default: false },
    variations: { type: [variationSchema], default: [] },
    tags: { type: [String], default: [] },
  },
  { timestamps: true },
);

productSchema.index({ merchantId: 1, slug: 1 }, { unique: true });
productSchema.index({ merchantId: 1, isAvailable: 1, categoryName: 1 });
productSchema.index({ name: 'text', description: 'text', tags: 'text' });

export const ProductModel = mongoose.model<IProduct>('Product', productSchema);
