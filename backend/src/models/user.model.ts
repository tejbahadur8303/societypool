import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { UserRole, UserSegment } from '../types/enums.js';

export interface IUser extends Document {
  _id: Types.ObjectId;
  phone: string;
  email?: string;
  passwordHash?: string;
  fullName: string;
  avatarUrl?: string;
  role: UserRole;
  segment: UserSegment;
  activeCommunityId?: Types.ObjectId;
  defaultAddressId?: Types.ObjectId;
  isPhoneVerified: boolean;
  isActive: boolean;
  rewardPoints: number;
  rewardCreditPaise: number;
  fcmTokens: string[];
  refreshTokenHash?: string;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    phone: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      match: /^\+?[1-9]\d{9,14}$/,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      sparse: true,
      unique: true,
    },
    passwordHash: {
      type: String,
      select: false,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    avatarUrl: { type: String, trim: true },
    role: {
      type: String,
      enum: Object.values(UserRole),
      default: UserRole.CUSTOMER,
      required: true,
    },
    segment: {
      type: String,
      enum: Object.values(UserSegment),
      default: UserSegment.SOCIETY_RESIDENT,
      required: true,
    },
    activeCommunityId: {
      type: Schema.Types.ObjectId,
      ref: 'Community',
    },
    defaultAddressId: {
      type: Schema.Types.ObjectId,
      ref: 'Address',
    },
    isPhoneVerified: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    rewardPoints: { type: Number, default: 0, min: 0 },
    rewardCreditPaise: { type: Number, default: 0, min: 0 },
    fcmTokens: { type: [String], default: [] },
    refreshTokenHash: { type: String, select: false },
    lastLoginAt: { type: Date },
  },
  { timestamps: true },
);

userSchema.index({ role: 1, isActive: 1 });
userSchema.index({ activeCommunityId: 1 });

export const UserModel = mongoose.model<IUser>('User', userSchema);
