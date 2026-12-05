import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { CustomerOrderModel } from '../../models/customerOrder.model.js';
import { MerchantModel } from '../../models/merchant.model.js';
import { ReviewModel } from '../../models/review.model.js';
import { CustomerOrderStatus } from '../../types/enums.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';

export const reviewsRouter = Router();

const createReviewSchema = z.object({
  customerOrderId: z.string().min(1),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(500).optional(),
});

reviewsRouter.get(
  '/merchant/:merchantId',
  asyncHandler(async (req, res) => {
    const reviews = await ReviewModel.find({ merchantId: req.params.merchantId })
      .populate('customerId', 'fullName avatarUrl')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    res.json({ success: true, data: reviews });
  }),
);

reviewsRouter.post(
  '/',
  authenticate,
  validate({ body: createReviewSchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createReviewSchema>;
    const order = await CustomerOrderModel.findById(body.customerOrderId);
    if (!order) throw new NotFoundError('Order not found');
    if (order.customerId.toString() !== req.user!.userId) {
      throw new ForbiddenError('Cannot review another customer order');
    }
    if (order.status !== CustomerOrderStatus.DELIVERED) {
      throw new BadRequestError('Reviews can only be submitted after delivery');
    }

    const existing = await ReviewModel.findOne({ customerOrderId: order._id });
    if (existing) throw new ConflictError('Order already reviewed');

    const review = await ReviewModel.create({
      customerId: new Types.ObjectId(req.user!.userId),
      merchantId: order.merchantId,
      customerOrderId: order._id,
      rating: body.rating,
      comment: body.comment,
    });

    const stats = await ReviewModel.aggregate([
      { $match: { merchantId: order.merchantId } },
      { $group: { _id: '$merchantId', avg: { $avg: '$rating' }, count: { $sum: 1 } } },
    ]);

    if (stats.length > 0) {
      await MerchantModel.findByIdAndUpdate(order.merchantId, {
        $set: {
          ratingAvg: Number(stats[0].avg.toFixed(2)),
          ratingCount: stats[0].count,
        },
      });
    }

    res.status(201).json({ success: true, data: review });
  }),
);
