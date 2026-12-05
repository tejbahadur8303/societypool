import { Types } from 'mongoose';
import { logger } from '../../config/logger.js';
import { CustomerOrderModel } from '../../models/customerOrder.model.js';
import { DeliveryModel } from '../../models/delivery.model.js';
import { MerchantModel } from '../../models/merchant.model.js';
import { OrderItemModel } from '../../models/orderItem.model.js';
import { OrderPoolModel } from '../../models/orderPool.model.js';
import { ProductModel } from '../../models/product.model.js';
import { UserModel } from '../../models/user.model.js';
import { recordAuditLog } from '../../services/audit.service.js';
import { emitPoolUpdated, emitUserEvent } from '../../sockets/socket.server.js';
import {
  CustomerOrderStatus,
  DeliveryStatus,
  NotificationType,
  PoolStatus,
  UserRole,
} from '../../types/enums.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../utils/errors.js';
import { runInTransaction } from '../../utils/transactions.js';
import { notifyPoolParticipants } from '../notifications/notifications.service.js';
import { initiateOrderRefund } from '../payments/payments.service.js';

async function restoreOrderStock(customerOrderId: Types.ObjectId): Promise<void> {
  const items = await OrderItemModel.find({ customerOrderId });
  for (const item of items) {
    if (item.variationId) {
      await ProductModel.updateOne(
        { _id: item.productId, 'variations.variationId': item.variationId },
        { $inc: { 'variations.$.stockQuantity': item.quantity } },
      );
    } else {
      await ProductModel.updateOne(
        { _id: item.productId },
        { $inc: { stockQuantity: item.quantity } },
      );
    }
  }
}

export async function cancelCustomerOrderInPool(params: {
  orderId: string;
  userId: string;
  reason?: string;
}) {
  const result = await runInTransaction(async (session) => {
    const opts = session ? { session } : {};
    const order = await CustomerOrderModel.findById(params.orderId, null, opts);
    if (!order) throw new NotFoundError('Order not found');
    if (order.customerId.toString() !== params.userId) {
      throw new ForbiddenError('Cannot cancel another customer order');
    }

    if (
      ![
        CustomerOrderStatus.PENDING_PAYMENT,
        CustomerOrderStatus.JOINED_POOL,
      ].includes(order.status)
    ) {
      throw new ConflictError(
        `Order cannot be cancelled once status is ${order.status}`,
        'CANCELLATION_WINDOW_CLOSED',
      );
    }

    const pool = await OrderPoolModel.findById(order.poolId, null, opts);
    if (!pool) throw new NotFoundError('Pool not found');

    if (
      ![PoolStatus.OPEN, PoolStatus.THRESHOLD_REACHED, PoolStatus.PAYMENT_PENDING].includes(
        pool.status,
      )
    ) {
      throw new ConflictError(
        'Pool has already been confirmed by the merchant and cannot be left',
        'POOL_LOCKED',
      );
    }

    if (new Date() > pool.paymentCutoffAt) {
      throw new ConflictError('Payment/cancellation cutoff window has passed', 'CUTOFF_PASSED');
    }

    const wasPaidContribution = order.countsTowardThreshold;
    order.status = CustomerOrderStatus.CANCELLED;
    order.countsTowardThreshold = false;
    order.cancelledReason = params.reason ?? 'Cancelled by customer before cutoff';
    await order.save(opts);

    if (wasPaidContribution) {
      const updatedPool = await OrderPoolModel.findByIdAndUpdate(
        pool._id,
        {
          $inc: {
            confirmedAmountPaise: -order.subtotalPaise,
            participantCount: -1,
          },
          $pull: { participantUserIds: order.customerId },
        },
        { new: true, ...opts },
      );

      if (updatedPool) {
        if (updatedPool.confirmedAmountPaise < 0) updatedPool.confirmedAmountPaise = 0;
        if (updatedPool.participantCount < 0) updatedPool.participantCount = 0;
        if (
          updatedPool.confirmedAmountPaise < updatedPool.minThresholdPaise &&
          updatedPool.status === PoolStatus.THRESHOLD_REACHED
        ) {
          updatedPool.status = PoolStatus.OPEN;
          updatedPool.deliveryEligible = false;
        }
        await updatedPool.save(opts);
      }

      await restoreOrderStock(order._id);
      return { order, pool: updatedPool ?? pool, needsRefund: true };
    } else {
      await OrderPoolModel.findByIdAndUpdate(
        pool._id,
        { $inc: { pendingAmountPaise: -order.subtotalPaise } },
        opts,
      );
      return { order, pool, needsRefund: false };
    }
  });

  if (result.needsRefund) {
    await initiateOrderRefund({
      customerOrderId: result.order._id.toString(),
      reason: params.reason ?? 'Customer left pool before confirmation cutoff',
      initiatedBy: params.userId,
    });
  }

  emitPoolUpdated({
    poolId: result.pool._id.toString(),
    communityId: result.pool.communityId.toString(),
    merchantId: result.pool.merchantId.toString(),
    event: 'pool:updated',
    payload: {
      poolId: result.pool._id.toString(),
      status: result.pool.status,
      confirmedAmountPaise: result.pool.confirmedAmountPaise,
      participantCount: result.pool.participantCount,
      deliveryEligible: result.pool.deliveryEligible,
    },
  });

  return result;
}

export async function transitionPoolByMerchant(params: {
  poolId: string;
  actorUserId: string;
  actorRole: UserRole;
  action: 'accept' | 'reject' | 'preparing' | 'ready' | 'handover' | 'complete';
  reason?: string;
  forceAcceptBelowThreshold?: boolean;
}) {
  const pool = await OrderPoolModel.findById(params.poolId);
  if (!pool) throw new NotFoundError('Order pool not found');

  const merchant = await MerchantModel.findById(pool.merchantId);
  if (!merchant) throw new NotFoundError('Merchant not found');

  if (
    params.actorRole !== UserRole.ADMIN &&
    merchant.ownerUserId.toString() !== params.actorUserId
  ) {
    throw new ForbiddenError('You do not own this merchant pool');
  }

  const paidOrders = await CustomerOrderModel.find({
    poolId: pool._id,
    countsTowardThreshold: true,
    status: {
      $nin: [
        CustomerOrderStatus.CANCELLED,
        CustomerOrderStatus.REFUNDED,
        CustomerOrderStatus.PAYMENT_FAILED,
      ],
    },
  });

  if (params.action === 'accept') {
    if (
      ![PoolStatus.OPEN, PoolStatus.THRESHOLD_REACHED, PoolStatus.PAYMENT_PENDING].includes(
        pool.status,
      )
    ) {
      throw new ConflictError(`Cannot accept pool in ${pool.status} state`);
    }
    if (paidOrders.length === 0) {
      throw new BadRequestError('Cannot accept a pool with zero paid customer orders');
    }
    if (
      pool.confirmedAmountPaise < pool.minThresholdPaise &&
      !params.forceAcceptBelowThreshold
    ) {
      throw new BadRequestError(
        'Pool has not met minimum threshold yet. Pass forceAcceptBelowThreshold=true to accept anyway.',
      );
    }

    pool.status = PoolStatus.CONFIRMED;
    pool.confirmedAt = new Date();
    await pool.save();

    await CustomerOrderModel.updateMany(
      { _id: { $in: paidOrders.map((o) => o._id) } },
      { $set: { status: CustomerOrderStatus.CONFIRMED } },
    );

    await notifyPoolParticipants(pool.participantUserIds, {
      type: NotificationType.MERCHANT_ACCEPTED,
      title: `${merchant.name} Accepted Pool ${pool.poolCode}`,
      body: 'Your group order is confirmed and entering preparation!',
      data: { poolId: pool._id.toString() },
    });
  } else if (params.action === 'reject') {
    if (
      [PoolStatus.COMPLETED, PoolStatus.CANCELLED, PoolStatus.EXPIRED].includes(pool.status)
    ) {
      throw new ConflictError(`Cannot reject pool in ${pool.status} state`);
    }

    pool.status = PoolStatus.CANCELLED;
    pool.cancelledReason = params.reason ?? 'Rejected by merchant';
    await pool.save();

    for (const order of paidOrders) {
      await restoreOrderStock(order._id);
      await initiateOrderRefund({
        customerOrderId: order._id.toString(),
        reason: pool.cancelledReason,
        initiatedBy: params.actorUserId,
      });
    }

    await notifyPoolParticipants(pool.participantUserIds, {
      type: NotificationType.SYSTEM_ALERT,
      title: `Pool ${pool.poolCode} Cancelled`,
      body: `${merchant.name} could not fulfill this pool (${pool.cancelledReason}). Full refunds have been initiated.`,
      data: { poolId: pool._id.toString() },
    });
  } else if (params.action === 'preparing') {
    if (pool.status !== PoolStatus.CONFIRMED) {
      throw new ConflictError('Pool must be CONFIRMED before starting preparation');
    }
    pool.status = PoolStatus.PREPARING;
    await pool.save();

    await CustomerOrderModel.updateMany(
      { _id: { $in: paidOrders.map((o) => o._id) } },
      { $set: { status: CustomerOrderStatus.PREPARING } },
    );
  } else if (params.action === 'ready') {
    if (![PoolStatus.CONFIRMED, PoolStatus.PREPARING].includes(pool.status)) {
      throw new ConflictError('Pool must be CONFIRMED or PREPARING to mark ready');
    }
    pool.status = PoolStatus.READY_FOR_DELIVERY;
    await pool.save();

    await CustomerOrderModel.updateMany(
      { _id: { $in: paidOrders.map((o) => o._id) } },
      { $set: { status: CustomerOrderStatus.READY_FOR_PICKUP } },
    );

    await DeliveryModel.findOneAndUpdate(
      { poolId: pool._id },
      {
        $setOnInsert: {
          poolId: pool._id,
          communityId: pool.communityId,
          merchantId: pool.merchantId,
          status: DeliveryStatus.UNASSIGNED,
          pickupOtp: String(Math.floor(1000 + Math.random() * 9000)),
        },
        $push: {
          trackingEvents: {
            status: DeliveryStatus.UNASSIGNED,
            note: 'Pool packed and ready for delivery partner pickup',
            timestamp: new Date(),
          },
        },
      },
      { upsert: true, new: true },
    );

    await notifyPoolParticipants(pool.participantUserIds, {
      type: NotificationType.ORDER_READY,
      title: `Order Ready at ${merchant.name}`,
      body: `Pool ${pool.poolCode} is packed and awaiting delivery pickup.`,
      data: { poolId: pool._id.toString() },
    });
  } else if (params.action === 'handover') {
    if (pool.status !== PoolStatus.READY_FOR_DELIVERY) {
      throw new ConflictError('Pool must be READY_FOR_DELIVERY before handover');
    }
    pool.status = PoolStatus.OUT_FOR_DELIVERY;
    await pool.save();

    await CustomerOrderModel.updateMany(
      { _id: { $in: paidOrders.map((o) => o._id) } },
      { $set: { status: CustomerOrderStatus.OUT_FOR_DELIVERY } },
    );

    await DeliveryModel.findOneAndUpdate(
      { poolId: pool._id },
      {
        $set: { status: DeliveryStatus.IN_TRANSIT, pickedUpAt: new Date() },
        $push: {
          trackingEvents: {
            status: DeliveryStatus.IN_TRANSIT,
            note: 'Handed over for neighbourhood delivery',
            timestamp: new Date(),
          },
        },
      },
      { upsert: true },
    );

    await notifyPoolParticipants(pool.participantUserIds, {
      type: NotificationType.DELIVERY_STARTED,
      title: `Pool ${pool.poolCode} is Out for Delivery!`,
      body: `Your neighbourhood pooled delivery from ${merchant.name} is on its way.`,
      data: { poolId: pool._id.toString() },
    });
  } else if (params.action === 'complete') {
    if (![PoolStatus.READY_FOR_DELIVERY, PoolStatus.OUT_FOR_DELIVERY].includes(pool.status)) {
      throw new ConflictError('Pool must be out for delivery or ready before completing');
    }
    pool.status = PoolStatus.COMPLETED;
    pool.completedAt = new Date();
    await pool.save();

    const now = new Date();
    await CustomerOrderModel.updateMany(
      { _id: { $in: paidOrders.map((o) => o._id) } },
      { $set: { status: CustomerOrderStatus.DELIVERED, deliveredAt: now } },
    );

    await DeliveryModel.findOneAndUpdate(
      { poolId: pool._id },
      {
        $set: { status: DeliveryStatus.DELIVERED, deliveredAt: now },
        $push: {
          trackingEvents: {
            status: DeliveryStatus.DELIVERED,
            note: 'Delivered to community participants',
            timestamp: now,
          },
        },
      },
    );

    // Award loyalty reward points (1 point per ₹10 spent)
    for (const order of paidOrders) {
      const points = Math.max(1, Math.floor(order.subtotalPaise / 1000));
      await UserModel.findByIdAndUpdate(order.customerId, {
        $inc: { rewardPoints: points },
      });
      emitUserEvent(order.customerId.toString(), 'order:updated', {
        orderId: order._id.toString(),
        status: CustomerOrderStatus.DELIVERED,
        poolId: pool._id.toString(),
      });
    }

    await notifyPoolParticipants(pool.participantUserIds, {
      type: NotificationType.ORDER_COMPLETED,
      title: `Pool ${pool.poolCode} Delivered!`,
      body: `Thank you for pooling with your neighbours! You saved on delivery from ${merchant.name}.`,
      data: { poolId: pool._id.toString() },
    });
  }

  emitPoolUpdated({
    poolId: pool._id.toString(),
    communityId: pool.communityId.toString(),
    merchantId: pool.merchantId.toString(),
    event: 'pool:updated',
    payload: {
      poolId: pool._id.toString(),
      poolCode: pool.poolCode,
      status: pool.status,
      confirmedAmountPaise: pool.confirmedAmountPaise,
      participantCount: pool.participantCount,
    },
  });

  await recordAuditLog({
    actorUserId: params.actorUserId,
    actorRole: params.actorRole,
    action: `POOL_${params.action.toUpperCase()}`,
    entityType: 'OrderPool',
    entityId: pool._id.toString(),
  });

  return pool;
}

export async function sweepExpiredPools(): Promise<{ expiredCount: number; readyCount: number }> {
  const now = new Date();
  let expiredCount = 0;
  let readyCount = 0;

  // 1. Threshold-reached pools whose join window closed -> move to PAYMENT_PENDING for merchant confirmation
  const thresholdClosedPools = await OrderPoolModel.find({
    status: PoolStatus.THRESHOLD_REACHED,
    closesAt: { $lte: now },
  });

  for (const pool of thresholdClosedPools) {
    pool.status = PoolStatus.PAYMENT_PENDING;
    await pool.save();
    readyCount += 1;
  }

  // 2. Open pools whose deadline passed without reaching threshold -> EXPIRED + auto-refund
  const expiredOpenPools = await OrderPoolModel.find({
    status: PoolStatus.OPEN,
    closesAt: { $lte: now },
  });

  for (const pool of expiredOpenPools) {
    pool.status = PoolStatus.EXPIRED;
    pool.cancelledReason = 'Pool deadline expired before reaching minimum threshold';
    await pool.save();
    expiredCount += 1;

    const paidOrders = await CustomerOrderModel.find({
      poolId: pool._id,
      countsTowardThreshold: true,
      status: CustomerOrderStatus.JOINED_POOL,
    });

    for (const order of paidOrders) {
      await restoreOrderStock(order._id);
      await initiateOrderRefund({
        customerOrderId: order._id.toString(),
        reason: 'Pool expired before reaching threshold',
      });
    }

    // Also close any lingering PENDING_PAYMENT orders
    await CustomerOrderModel.updateMany(
      { poolId: pool._id, status: CustomerOrderStatus.PENDING_PAYMENT },
      {
        $set: {
          status: CustomerOrderStatus.CANCELLED,
          cancelledReason: 'Pool expired',
        },
      },
    );

    await notifyPoolParticipants(pool.participantUserIds, {
      type: NotificationType.POOL_EXPIRED,
      title: `Pool ${pool.poolCode} Expired`,
      body: 'Minimum pool threshold was not met before the deadline. Any paid amounts have been automatically refunded.',
      data: { poolId: pool._id.toString() },
    });

    emitPoolUpdated({
      poolId: pool._id.toString(),
      communityId: pool.communityId.toString(),
      merchantId: pool.merchantId.toString(),
      event: 'pool:updated',
      payload: {
        poolId: pool._id.toString(),
        status: PoolStatus.EXPIRED,
      },
    });
  }

  if (expiredCount > 0 || readyCount > 0) {
    logger.info({ expiredCount, readyCount }, 'Pool expiry sweep completed');
  }

  return { expiredCount, readyCount };
}
