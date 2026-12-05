import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { SupportTicketCategory, SupportTicketStatus } from '../types/enums.js';

export interface ISupportTicket extends Document {
  _id: Types.ObjectId;
  ticketNumber: string;
  userId: Types.ObjectId;
  customerOrderId?: Types.ObjectId;
  poolId?: Types.ObjectId;
  category: SupportTicketCategory;
  subject: string;
  description: string;
  status: SupportTicketStatus;
  assignedAdminId?: Types.ObjectId;
  resolutionNote?: string;
  resolvedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const supportTicketSchema = new Schema<ISupportTicket>(
  {
    ticketNumber: { type: String, required: true, unique: true, uppercase: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    customerOrderId: { type: Schema.Types.ObjectId, ref: 'CustomerOrder' },
    poolId: { type: Schema.Types.ObjectId, ref: 'OrderPool' },
    category: {
      type: String,
      enum: Object.values(SupportTicketCategory),
      required: true,
    },
    subject: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    status: {
      type: String,
      enum: Object.values(SupportTicketStatus),
      default: SupportTicketStatus.OPEN,
      required: true,
    },
    assignedAdminId: { type: Schema.Types.ObjectId, ref: 'User' },
    resolutionNote: { type: String, trim: true },
    resolvedAt: { type: Date },
  },
  { timestamps: true },
);

supportTicketSchema.index({ userId: 1, createdAt: -1 });
supportTicketSchema.index({ status: 1, createdAt: -1 });

export const SupportTicketModel = mongoose.model<ISupportTicket>(
  'SupportTicket',
  supportTicketSchema,
);
