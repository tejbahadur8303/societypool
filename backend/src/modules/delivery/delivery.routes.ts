import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { DeliveryModel } from '../../models/delivery.model.js';
import { OrderPoolModel } from '../../models/orderPool.model.js';
import { DeliveryStatus, PoolStatus, UserRole } from '../../types/enums.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { transitionPoolByMerchant } from '../pools/pools.service.js';

export const deliveryRouter = Router();

deliveryRouter.use(authenticate);

const updateDeliverySchema = z.object({
  status: z.nativeEnum(DeliveryStatus),
  note: z.string().max(250).optional(),
  dropOffNotes: z.string().max(250).optional(),
});

deliveryRouter.get(
  '/available',
  requireRole(UserRole.DELIVERY_PARTNER, UserRole.ADMIN),
  asyncHandler(async (_req, res) => {
    const deliveries = await DeliveryModel.find({
      status: DeliveryStatus.UNASSIGNED,
    })
      .populate('merchantId', 'name addressLine phone')
      .populate('communityId', 'name addressLine city pincode')
      .populate('poolId', 'poolCode participantCount confirmedAmountPaise')
      .sort({ createdAt: 1 })
      .lean();

    res.json({ success: true, data: deliveries });
  }),
);

deliveryRouter.get(
  '/my-tasks',
  requireRole(UserRole.DELIVERY_PARTNER, UserRole.ADMIN),
  asyncHandler(async (req, res) => {
    const filter =
      req.user!.role === UserRole.ADMIN
        ? {}
        : { deliveryPartnerId: new Types.ObjectId(req.user!.userId) };

    const deliveries = await DeliveryModel.find(filter)
      .populate('merchantId', 'name addressLine phone')
      .populate('communityId', 'name addressLine city pincode')
      .populate('poolId', 'poolCode status participantCount confirmedAmountPaise')
      .sort({ updatedAt: -1 })
      .limit(50)
      .lean();

    res.json({ success: true, data: deliveries });
  }),
);

deliveryRouter.post(
  '/:deliveryId/claim',
  requireRole(UserRole.DELIVERY_PARTNER, UserRole.ADMIN),
  asyncHandler(async (req, res) => {
    const updated = await DeliveryModel.findOneAndUpdate(
      {
        _id: req.params.deliveryId,
        status: DeliveryStatus.UNASSIGNED,
      },
      {
        $set: {
          deliveryPartnerId: new Types.ObjectId(req.user!.userId),
          status: DeliveryStatus.ASSIGNED,
          assignedAt: new Date(),
        },
        $push: {
          trackingEvents: {
            status: DeliveryStatus.ASSIGNED,
            note: 'Delivery partner assigned',
            timestamp: new Date(),
          },
        },
      },
      { new: true },
    );

    if (!updated) {
      throw new ConflictError('Delivery task is already claimed or unavailable');
    }

    res.json({ success: true, data: updated });
  }),
);

deliveryRouter.patch(
  '/:deliveryId/status',
  requireRole(UserRole.DELIVERY_PARTNER, UserRole.MERCHANT, UserRole.ADMIN),
  validate({ body: updateDeliverySchema }),
  asyncHandler(async (req, res) => {
    const delivery = await DeliveryModel.findById(req.params.deliveryId);
    if (!delivery) throw new NotFoundError('Delivery record not found');

    if (
      req.user!.role === UserRole.DELIVERY_PARTNER &&
      delivery.deliveryPartnerId?.toString() !== req.user!.userId
    ) {
      throw new ForbiddenError('This delivery is assigned to another partner');
    }

    const body = req.body as z.infer<typeof updateDeliverySchema>;
    delivery.status = body.status;
    if (body.dropOffNotes) delivery.dropOffNotes = body.dropOffNotes;
    delivery.trackingEvents.push({
      status: body.status,
      note: body.note ?? `Status updated to ${body.status}`,
      timestamp: new Date(),
    });

    if (body.status === DeliveryStatus.PICKED_UP || body.status === DeliveryStatus.IN_TRANSIT) {
      delivery.pickedUpAt = delivery.pickedUpAt ?? new Date();
      await delivery.save();
      const pool = await OrderPoolModel.findById(delivery.poolId);
      if (pool && pool.status === PoolStatus.READY_FOR_DELIVERY) {
        await transitionPoolByMerchant({
          poolId: pool._id.toString(),
          actorUserId: req.user!.userId,
          actorRole: UserRole.ADMIN,
          action: 'handover',
        });
      }
    } else if (body.status === DeliveryStatus.DELIVERED) {
      delivery.deliveredAt = new Date();
      await delivery.save();
      await transitionPoolByMerchant({
        poolId: delivery.poolId.toString(),
        actorUserId: req.user!.userId,
        actorRole: UserRole.ADMIN,
        action: 'complete',
      });
    } else {
      await delivery.save();
    }

    res.json({ success: true, data: delivery });
  }),
);
