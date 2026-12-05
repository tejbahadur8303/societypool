import crypto from 'node:crypto';
import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { SupportTicketModel } from '../../models/supportTicket.model.js';
import { SupportTicketCategory } from '../../types/enums.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const supportRouter = Router();

supportRouter.use(authenticate);

const createTicketSchema = z.object({
  category: z.nativeEnum(SupportTicketCategory),
  subject: z.string().min(4).max(160),
  description: z.string().min(10).max(2000),
  customerOrderId: z.string().optional(),
  poolId: z.string().optional(),
});

supportRouter.get(
  '/my-tickets',
  asyncHandler(async (req, res) => {
    const tickets = await SupportTicketModel.find({ userId: req.user!.userId })
      .sort({ createdAt: -1 })
      .lean();
    res.json({ success: true, data: tickets });
  }),
);

supportRouter.post(
  '/tickets',
  validate({ body: createTicketSchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createTicketSchema>;
    const ticket = await SupportTicketModel.create({
      ticketNumber: `TKT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      userId: new Types.ObjectId(req.user!.userId),
      category: body.category,
      subject: body.subject,
      description: body.description,
      customerOrderId: body.customerOrderId ? new Types.ObjectId(body.customerOrderId) : undefined,
      poolId: body.poolId ? new Types.ObjectId(body.poolId) : undefined,
    });
    res.status(201).json({ success: true, data: ticket });
  }),
);
