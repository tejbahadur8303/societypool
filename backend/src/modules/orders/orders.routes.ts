import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { CustomerOrderModel } from '../../models/customerOrder.model.js';
import { DeliveryModel } from '../../models/delivery.model.js';
import { OrderItemModel } from '../../models/orderItem.model.js';
import { PaymentModel } from '../../models/payment.model.js';
import { UserRole } from '../../types/enums.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { cancelCustomerOrderInPool } from '../pools/pools.service.js';

export const ordersRouter = Router();

ordersRouter.use(authenticate);

const cancelOrderSchema = z.object({
  reason: z.string().max(250).optional(),
});

ordersRouter.get(
  '/my',
  asyncHandler(async (req, res) => {
    const orders = await CustomerOrderModel.find({ customerId: req.user!.userId })
      .populate('merchantId', 'name logoUrl categories estimatedPrepMinutes')
      .populate('poolId', 'poolCode status confirmedAmountPaise minThresholdPaise participantCount closesAt deliveryEligible')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    res.json({ success: true, data: orders });
  }),
);

ordersRouter.get(
  '/:orderId',
  asyncHandler(async (req, res) => {
    const order = await CustomerOrderModel.findById(req.params.orderId)
      .populate('merchantId', 'name logoUrl phone addressLine estimatedPrepMinutes')
      .populate('poolId')
      .lean();

    if (!order) throw new NotFoundError('Order not found');

    if (
      req.user!.role === UserRole.CUSTOMER &&
      order.customerId.toString() !== req.user!.userId
    ) {
      throw new ForbiddenError('Cannot access another customer order');
    }

    const [items, payment, delivery] = await Promise.all([
      OrderItemModel.find({ customerOrderId: order._id }).lean(),
      PaymentModel.findOne({ customerOrderId: order._id }).lean(),
      DeliveryModel.findOne({ poolId: order.poolId })
        .populate('deliveryPartnerId', 'fullName phone')
        .lean(),
    ]);

    res.json({
      success: true,
      data: {
        order,
        items,
        payment,
        delivery,
      },
    });
  }),
);

ordersRouter.post(
  '/:orderId/cancel',
  validate({ body: cancelOrderSchema.optional() }),
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as z.infer<typeof cancelOrderSchema>;
    const result = await cancelCustomerOrderInPool({
      orderId: req.params.orderId,
      userId: req.user!.userId,
      reason: body.reason,
    });
    res.json({ success: true, data: result });
  }),
);
