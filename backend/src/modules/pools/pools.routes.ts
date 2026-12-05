import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { CustomerOrderModel } from '../../models/customerOrder.model.js';
import { DeliveryModel } from '../../models/delivery.model.js';
import { MerchantModel } from '../../models/merchant.model.js';
import { OrderItemModel } from '../../models/orderItem.model.js';
import { OrderPoolModel } from '../../models/orderPool.model.js';
import { PoolStatus, UserRole } from '../../types/enums.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { findCompatiblePools, matchAndCreatePooledCheckout } from './matching.service.js';
import { transitionPoolByMerchant } from './pools.service.js';

export const poolsRouter = Router();

const listPoolsQuery = z.object({
  communityId: z.string().optional(),
  merchantId: z.string().optional(),
  status: z.nativeEnum(PoolStatus).optional(),
  activeOnly: z.enum(['true', 'false']).optional(),
});

const checkoutPoolSchema = z.object({
  communityId: z.string().min(1),
  merchantId: z.string().min(1),
  addressId: z.string().min(1),
  targetPoolId: z.string().optional(),
  createNewPool: z.boolean().optional(),
  windowMinutes: z.number().int().min(5).max(180).optional(),
  notes: z.string().max(300).optional(),
});

const merchantActionSchema = z.object({
  reason: z.string().max(250).optional(),
  forceAcceptBelowThreshold: z.boolean().optional(),
});

poolsRouter.get(
  '/',
  authenticate,
  validate({ query: listPoolsQuery }),
  asyncHandler(async (req, res) => {
    const query = req.query as z.infer<typeof listPoolsQuery>;
    const filter: Record<string, unknown> = {};

    if (query.communityId && Types.ObjectId.isValid(query.communityId)) {
      filter.communityId = new Types.ObjectId(query.communityId);
    } else if (req.user!.role === UserRole.CUSTOMER && req.user!.activeCommunityId) {
      filter.communityId = new Types.ObjectId(req.user!.activeCommunityId);
    }

    if (query.merchantId && Types.ObjectId.isValid(query.merchantId)) {
      filter.merchantId = new Types.ObjectId(query.merchantId);
    } else if (req.user!.role === UserRole.MERCHANT) {
      const merchant = await MerchantModel.findOne({ ownerUserId: req.user!.userId }).lean();
      if (merchant) filter.merchantId = merchant._id;
    }

    if (query.status) {
      filter.status = query.status;
    } else if (query.activeOnly === 'true') {
      filter.status = { $in: [PoolStatus.OPEN, PoolStatus.THRESHOLD_REACHED] };
      filter.closesAt = { $gt: new Date() };
    }

    const pools = await OrderPoolModel.find(filter)
      .populate('merchantId', 'name categories logoUrl estimatedPrepMinutes minPoolThresholdPaise pooledDeliveryFeePaise baseDeliveryFeePaise')
      .populate('communityId', 'name type city')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    res.json({ success: true, data: pools });
  }),
);

poolsRouter.get(
  '/compatible',
  authenticate,
  asyncHandler(async (req, res) => {
    const communityId =
      (req.query.communityId as string | undefined) || req.user!.activeCommunityId;
    const merchantId = req.query.merchantId as string | undefined;

    if (!communityId || !merchantId) {
      res.json({ success: true, data: [] });
      return;
    }

    const pools = await findCompatiblePools({
      communityId,
      merchantId,
      customerId: req.user!.userId,
    });
    res.json({ success: true, data: pools });
  }),
);

poolsRouter.get(
  '/:poolId',
  authenticate,
  asyncHandler(async (req, res) => {
    const pool = await OrderPoolModel.findById(req.params.poolId)
      .populate('merchantId', 'name categories addressLine phone estimatedPrepMinutes minPoolThresholdPaise baseDeliveryFeePaise pooledDeliveryFeePaise')
      .populate('communityId', 'name type addressLine city pincode')
      .lean();

    if (!pool) throw new NotFoundError('Pool not found');

    const [orders, items, delivery] = await Promise.all([
      CustomerOrderModel.find({ poolId: pool._id })
        .populate('customerId', 'fullName avatarUrl phone')
        .sort({ createdAt: 1 })
        .lean(),
      OrderItemModel.find({ poolId: pool._id }).lean(),
      DeliveryModel.findOne({ poolId: pool._id })
        .populate('deliveryPartnerId', 'fullName phone')
        .lean(),
    ]);

    const itemsByOrderId = new Map<string, typeof items>();
    for (const item of items) {
      const key = item.customerOrderId.toString();
      const existing = itemsByOrderId.get(key) ?? [];
      existing.push(item);
      itemsByOrderId.set(key, existing);
    }

    const isPrivileged =
      req.user!.role === UserRole.ADMIN ||
      req.user!.role === UserRole.MERCHANT ||
      req.user!.role === UserRole.DELIVERY_PARTNER;

    const subOrders = orders.map((order) => {
      const cust = order.customerId as unknown as {
        _id?: Types.ObjectId;
        fullName?: string;
        avatarUrl?: string;
        phone?: string;
      };
      const isOwner = cust?._id?.toString() === req.user!.userId;
      return {
        orderId: order._id.toString(),
        orderNumber: order.orderNumber,
        customerName: cust?.fullName ?? 'Neighbour',
        customerAvatarUrl: cust?.avatarUrl,
        ...(isPrivileged || isOwner ? { customerPhone: cust?.phone } : {}),
        status: order.status,
        subtotalPaise: order.subtotalPaise,
        taxPaise: order.taxPaise,
        deliveryFeePaise: order.deliveryFeePaise,
        totalPayablePaise: order.totalPayablePaise,
        countsTowardThreshold: order.countsTowardThreshold,
        deliveryAddressSnapshot: isPrivileged || isOwner ? order.deliveryAddressSnapshot : undefined,
        items: isPrivileged || isOwner ? itemsByOrderId.get(order._id.toString()) ?? [] : [],
        createdAt: order.createdAt,
      };
    });

    if (req.user!.role === UserRole.MERCHANT) {
      const merchant = await MerchantModel.findById(pool.merchantId);
      if (merchant && merchant.ownerUserId.toString() !== req.user!.userId) {
        throw new ForbiddenError('Cannot view another merchant pool details');
      }
    }

    res.json({
      success: true,
      data: {
        pool,
        subOrders,
        delivery,
      },
    });
  }),
);

poolsRouter.post(
  '/checkout',
  authenticate,
  validate({ body: checkoutPoolSchema }),
  asyncHandler(async (req, res) => {
    const result = await matchAndCreatePooledCheckout({
      customerId: req.user!.userId,
      ...req.body,
    });
    res.status(201).json({ success: true, data: result });
  }),
);

for (const action of ['accept', 'reject', 'preparing', 'ready', 'handover', 'complete'] as const) {
  poolsRouter.post(
    `/:poolId/${action}`,
    authenticate,
    requireRole(UserRole.MERCHANT, UserRole.ADMIN),
    validate({ body: merchantActionSchema.optional() }),
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as z.infer<typeof merchantActionSchema>;
      const updated = await transitionPoolByMerchant({
        poolId: req.params.poolId,
        actorUserId: req.user!.userId,
        actorRole: req.user!.role,
        action,
        reason: body.reason,
        forceAcceptBelowThreshold: body.forceAcceptBelowThreshold,
      });
      res.json({ success: true, data: updated });
    }),
  );
}
