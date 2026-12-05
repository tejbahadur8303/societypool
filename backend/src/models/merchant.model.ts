import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { MerchantCategory, VerificationStatus } from '../types/enums.js';

export interface IMerchant extends Document {
  _id: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  name: string;
  slug: string;
  description: string;
  categories: MerchantCategory[];
  logoUrl?: string;
  bannerUrl?: string;
  phone: string;
  email?: string;
  addressLine: string;
  city: string;
  pincode: string;
  location: {
    type: 'Point';
    coordinates: [number, number];
  };
  serviceRadiusMeters: number;
  servedCommunityIds: Types.ObjectId[];
  operatingHours: {
    openTime: string; // HH:mm
    closeTime: string; // HH:mm
    isOpenNow: boolean;
  };
  minPoolThresholdPaise: number;
  baseDeliveryFeePaise: number;
  pooledDeliveryFeePaise: number;
  maxPoolParticipants: number;
  defaultPoolWindowMinutes: number;
  estimatedPrepMinutes: number;
  maxConcurrentPools: number;
  deliveryCapacityPerWindow: number;
  gstNumber?: string;
  fssaiLicense?: string;
  verificationStatus: VerificationStatus;
  isDeliveryAvailable: boolean;
  isActive: boolean;
  ratingAvg: number;
  ratingCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const merchantSchema = new Schema<IMerchant>(
  {
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, default: '', trim: true, maxlength: 500 },
    categories: {
      type: [String],
      enum: Object.values(MerchantCategory),
      required: true,
      validate: {
        validator: (arr: string[]) => arr.length > 0,
        message: 'Merchant must have at least one category',
      },
    },
    logoUrl: { type: String, trim: true },
    bannerUrl: { type: String, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true },
    addressLine: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true },
    pincode: { type: String, required: true, trim: true, match: /^\d{6}$/ },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point',
        required: true,
      },
      coordinates: {
        type: [Number],
        required: true,
        validate: {
          validator: (coords: number[]) => coords.length === 2,
          message: 'Coordinates must be [longitude, latitude]',
        },
      },
    },
    serviceRadiusMeters: { type: Number, default: 3000, min: 200, max: 25000 },
    servedCommunityIds: [{ type: Schema.Types.ObjectId, ref: 'Community' }],
    operatingHours: {
      openTime: { type: String, default: '07:00' },
      closeTime: { type: String, default: '22:30' },
      isOpenNow: { type: Boolean, default: true },
    },
    minPoolThresholdPaise: { type: Number, required: true, default: 20000, min: 5000 },
    baseDeliveryFeePaise: { type: Number, required: true, default: 3000, min: 0 },
    pooledDeliveryFeePaise: { type: Number, required: true, default: 0, min: 0 },
    maxPoolParticipants: { type: Number, default: 20, min: 2, max: 100 },
    defaultPoolWindowMinutes: { type: Number, default: 30, min: 5, max: 180 },
    estimatedPrepMinutes: { type: Number, default: 20, min: 5, max: 120 },
    maxConcurrentPools: { type: Number, default: 10, min: 1, max: 100 },
    deliveryCapacityPerWindow: { type: Number, default: 30, min: 1, max: 200 },
    gstNumber: { type: String, trim: true },
    fssaiLicense: { type: String, trim: true },
    verificationStatus: {
      type: String,
      enum: Object.values(VerificationStatus),
      default: VerificationStatus.PENDING,
    },
    isDeliveryAvailable: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true },
    ratingAvg: { type: Number, default: 4.5, min: 0, max: 5 },
    ratingCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true },
);

merchantSchema.index({ location: '2dsphere' });
merchantSchema.index({ categories: 1, verificationStatus: 1, isActive: 1 });
merchantSchema.index({ servedCommunityIds: 1, isActive: 1 });
merchantSchema.index({ ownerUserId: 1 });

export const MerchantModel = mongoose.model<IMerchant>('Merchant', merchantSchema);
