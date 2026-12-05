import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface IAddress extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  communityId?: Types.ObjectId;
  label: string; // Home, Hostel Room, PG
  recipientName: string;
  phone: string;
  flatOrRoom: string;
  buildingOrBlock?: string;
  streetLine: string;
  landmark?: string;
  city: string;
  pincode: string;
  deliveryInstructions?: string;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const addressSchema = new Schema<IAddress>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    communityId: { type: Schema.Types.ObjectId, ref: 'Community' },
    label: { type: String, required: true, trim: true, maxlength: 40 },
    recipientName: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, trim: true },
    flatOrRoom: { type: String, required: true, trim: true, maxlength: 60 },
    buildingOrBlock: { type: String, trim: true, maxlength: 60 },
    streetLine: { type: String, required: true, trim: true, maxlength: 200 },
    landmark: { type: String, trim: true, maxlength: 120 },
    city: { type: String, required: true, trim: true },
    pincode: { type: String, required: true, trim: true, match: /^\d{6}$/ },
    deliveryInstructions: { type: String, trim: true, maxlength: 250 },
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true },
);

addressSchema.index({ userId: 1, isDefault: -1 });

export const AddressModel = mongoose.model<IAddress>('Address', addressSchema);
