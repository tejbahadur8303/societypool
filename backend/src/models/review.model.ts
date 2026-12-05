import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface IReview extends Document {
  _id: Types.ObjectId;
  customerId: Types.ObjectId;
  merchantId: Types.ObjectId;
  customerOrderId: Types.ObjectId;
  rating: number;
  comment?: string;
  createdAt: Date;
  updatedAt: Date;
}

const reviewSchema = new Schema<IReview>(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    merchantId: { type: Schema.Types.ObjectId, ref: 'Merchant', required: true },
    customerOrderId: { type: Schema.Types.ObjectId, ref: 'CustomerOrder', required: true, unique: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true },
);

reviewSchema.index({ merchantId: 1, createdAt: -1 });

export const ReviewModel = mongoose.model<IReview>('Review', reviewSchema);
