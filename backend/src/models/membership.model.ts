import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { MembershipStatus } from '../types/enums.js';

export interface IMembership extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  communityId: Types.ObjectId;
  unitNumber: string; // Flat no, hostel room, PG bed
  blockOrWing?: string;
  residentType: string;
  status: MembershipStatus;
  verifiedBy?: Types.ObjectId;
  verifiedAt?: Date;
  verificationNote?: string;
  createdAt: Date;
  updatedAt: Date;
}

const membershipSchema = new Schema<IMembership>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    communityId: { type: Schema.Types.ObjectId, ref: 'Community', required: true },
    unitNumber: { type: String, required: true, trim: true, maxlength: 40 },
    blockOrWing: { type: String, trim: true, maxlength: 40 },
    residentType: { type: String, default: 'RESIDENT', trim: true },
    status: {
      type: String,
      enum: Object.values(MembershipStatus),
      default: MembershipStatus.PENDING,
      required: true,
    },
    verifiedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    verifiedAt: { type: Date },
    verificationNote: { type: String, trim: true },
  },
  { timestamps: true },
);

membershipSchema.index({ userId: 1, communityId: 1 }, { unique: true });
membershipSchema.index({ communityId: 1, status: 1 });

export const MembershipModel = mongoose.model<IMembership>('Membership', membershipSchema);
