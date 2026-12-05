import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { PaymentModel } from '../../models/payment.model.js';
import { RefundModel } from '../../models/refund.model.js';
import { UserRole } from '../../types/enums.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { BadRequestError } from '../../utils/errors.js';
import {
  initiateOrderRefund,
  markPaymentFailed,
  processRazorpayWebhook,
  verifyCheckoutAndCapture,
} from './payments.service.js';

export const paymentsRouter = Router();

const verifySchema = z.object({
  razorpayOrderId: z.string().min(4),
  razorpayPaymentId: z.string().min(4),
  razorpaySignature: z.string().min(10),
  method: z.string().optional(),
});

const failureSchema = z.object({
  razorpayOrderId: z.string().min(4),
  reason: z.string().min(2).max(200),
});

const refundSchema = z.object({
  customerOrderId: z.string().min(1),
  reason: z.string().min(3).max(250),
  amountPaise: z.number().int().min(100).optional(),
});

// Raw body must be preserved on /webhook via express.raw / verify hook in app.ts
paymentsRouter.post(
  '/webhook',
  asyncHandler(async (req, res) => {
    const signature = (req.headers['x-razorpay-signature'] as string | undefined) ?? '';
    const eventId =
      (req.headers['x-razorpay-event-id'] as string | undefined) ||
      `${req.body?.event ?? 'evt'}_${req.body?.created_at ?? Date.now()}`;

    const rawBody = (req as unknown as { rawBody?: Buffer }).rawBody;
    if (!rawBody) {
      throw new BadRequestError('Raw webhook payload unavailable for signature verification');
    }

    const result = await processRazorpayWebhook({
      rawBody,
      signature,
      eventId,
      payload: req.body,
    });

    res.json({ success: true, data: result });
  }),
);

paymentsRouter.post(
  '/verify',
  authenticate,
  validate({ body: verifySchema }),
  asyncHandler(async (req, res) => {
    const result = await verifyCheckoutAndCapture({
      userId: req.user!.userId,
      ...req.body,
    });
    res.json({
      success: true,
      data: {
        alreadyProcessed: result.alreadyProcessed,
        payment: result.payment,
        order: result.order,
        pool: result.pool,
        thresholdJustReached: result.thresholdJustReached,
      },
    });
  }),
);

paymentsRouter.post(
  '/failure',
  authenticate,
  validate({ body: failureSchema }),
  asyncHandler(async (req, res) => {
    const result = await markPaymentFailed({
      razorpayOrderId: req.body.razorpayOrderId,
      reason: req.body.reason,
      userId: req.user!.userId,
    });
    res.json({ success: true, data: result });
  }),
);

paymentsRouter.get(
  '/history',
  authenticate,
  asyncHandler(async (req, res) => {
    const [payments, refunds] = await Promise.all([
      PaymentModel.find({ customerId: req.user!.userId })
        .populate('customerOrderId', 'orderNumber status totalPayablePaise')
        .populate('merchantId', 'name')
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      RefundModel.find({ customerId: req.user!.userId }).sort({ createdAt: -1 }).limit(50).lean(),
    ]);

    res.json({ success: true, data: { payments, refunds } });
  }),
);

paymentsRouter.post(
  '/refunds',
  authenticate,
  requireRole(UserRole.ADMIN, UserRole.MERCHANT),
  validate({ body: refundSchema }),
  asyncHandler(async (req, res) => {
    const refund = await initiateOrderRefund({
      customerOrderId: req.body.customerOrderId,
      reason: req.body.reason,
      initiatedBy: req.user!.userId,
      amountPaise: req.body.amountPaise,
    });
    res.status(201).json({ success: true, data: refund });
  }),
);
