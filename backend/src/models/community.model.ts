import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { CommunityType, VerificationStatus } from '../types/enums.js';

export interface ICommunity extends Document {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  type: CommunityType;
  code: string;
  addressLine: string;
  landmark?: string;
  city: string;
  state: string;
  pincode: string;
  location: {
    type: 'Point';
    coordinates: [number, number]; // [lng, lat]
  };
  requiresGateVerification: boolean;
  verificationStatus: VerificationStatus;
  memberCount: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const communitySchema = new Schema<ICommunity>(
  {
    name: { type: String, required: true, trim: true, maxlength: 140 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    type: {
      type: String,
      enum: Object.values(CommunityType),
      required: true,
    },
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    addressLine: { type: String, required: true, trim: true },
    landmark: { type: String, trim: true },
    city: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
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
    requiresGateVerification: { type: Boolean, default: true },
    verificationStatus: {
      type: String,
      enum: Object.values(VerificationStatus),
      default: VerificationStatus.PENDING,
    },
    memberCount: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

communitySchema.index({ location: '2dsphere' });
communitySchema.index({ city: 1, pincode: 1, verificationStatus: 1 });

export const CommunityModel = mongoose.model<ICommunity>('Community', communitySchema);
