import mongoose, { Schema, type Document } from 'mongoose';

export interface IOtpChallenge extends Document {
  phone: string;
  otpHash: string;
  purpose: 'LOGIN' | 'REGISTER';
  attempts: number;
  maxAttempts: number;
  expiresAt: Date;
  consumedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const otpChallengeSchema = new Schema<IOtpChallenge>(
  {
    phone: { type: String, required: true, trim: true },
    otpHash: { type: String, required: true },
    purpose: { type: String, enum: ['LOGIN', 'REGISTER'], default: 'LOGIN' },
    attempts: { type: Number, default: 0, min: 0 },
    maxAttempts: { type: Number, default: 5 },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date },
  },
  { timestamps: true },
);

otpChallengeSchema.index({ phone: 1, createdAt: -1 });
otpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const OtpChallengeModel = mongoose.model<IOtpChallenge>('OtpChallenge', otpChallengeSchema);
