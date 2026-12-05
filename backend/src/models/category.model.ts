import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface ICategory extends Document {
  _id: Types.ObjectId;
  merchantId?: Types.ObjectId; // null for global platform categories
  name: string;
  slug: string;
  iconName: string;
  imageUrl?: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const categorySchema = new Schema<ICategory>(
  {
    merchantId: { type: Schema.Types.ObjectId, ref: 'Merchant', default: null },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, lowercase: true, trim: true },
    iconName: { type: String, default: 'shopping_bag' },
    imageUrl: { type: String, trim: true },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

categorySchema.index({ merchantId: 1, slug: 1 }, { unique: true });

export const CategoryModel = mongoose.model<ICategory>('Category', categorySchema);
