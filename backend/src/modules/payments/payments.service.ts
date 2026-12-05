import { Types, type ClientSession } from 'mongoose';
import { logger } from '../../config/logger.js';
import { CartModel } from '../../models/cart.model.js';
import { CustomerOrderModel } from '../../models/customerOrder.model.js';
import { OrderItemModel } from '../../models/orderItem.model.js';
import { OrderPoolModel } from '../../models/orderPool.model.js';
import { PaymentModel } from '../../models/payment.model.js';
import { ProductModel } from '../../models/product.model.js';
import { RefundModel } from '../../models/refund.model.js';
import { UserModel } from '../../models/user.model.js';
import { recordAuditLog } from '../../services/audit.service.js';
import { emitPoolUpdated, emitUserEvent } from '../../sockets/socket.server.js';
import {
  CustomerOrderStatus,
  NotificationType,
  PaymentStatus,
  PoolStatus,
  RefundStatus,
} from '../../types/enums.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../utils/errors.js';
import { formatPaiseToInr } from '../../utils/money.js';
import { runInTransaction } from '../../utils/transactions.js';
import { notifyPoolParticipants, sendNotification } from '../notifications/notifications.service.js';
import { paymentGateway } from './razorpay.provider.js';

function sessionOpts(session: ClientSession | null) {
  return session ? { session } : {};
}

export async function initiateOrderRefund(params: {
  customerOrderId: string;
  reason: string;
  initiatedBy?: string;
  amountPaise?: number;
}) {
  const order = await CustomerOrderModel.findById(params.customerOrderId);
  if (!order) throw new NotFoundError('Order not found');

  const payment = await PaymentModel.findOne({
    customerOrderId: order._id,
    status: { $in: [PaymentStatus.CAPTURED, PaymentStatus.REFUND_PENDING] },
  });

  if (!payment || !payment.razorpayPaymentId) {
    return null;
  }

  const existingRefund = await RefundModel.findOne({
    paymentId: payment._id,
    status: { $in: [RefundStatus.INITIATED, RefundStatus.PROCESSED] },
    amountPaise: params.amountPaise ?? payment.amountPaise,
  });
  if (existingRefund) return existingRefund;

  const refundAmount = params.amountPaise ?? payment.amountPaise;
  if (refundAmount > payment.amountPaise) {
    throw new BadRequestError('Refund amount cannot exceed captured payment');
  }

  const gatewayRefund = await paymentGateway.createRefund({
    razorpayPaymentId: payment.razorpayPaymentId,
    amountPaise: refundAmount,
    notes: {
      customerOrderId: order._id.toString(),
      reason: params.reason,
    },
  });

  const refund = await RefundModel.create({
    paymentId: payment._id,
    customerOrderId: order._id,
    customerId: order.customerId,
    poolId: order.poolId,
    amountPaise: refundAmount,
    reason: params.reason,
    razorpayRefundId: gatewayRefund.razorpayRefundId,
    status: gatewayRefund.status === 'processed' ? RefundStatus.PROCESSED : RefundStatus.INITIATED,
    initiatedBy: params.initiatedBy ? new Types.ObjectId(params.initiatedBy) : undefined,
    processedAt: gatewayRefund.status === 'processed' ? new Date() : undefined,
  });

  if (refundAmount === payment.amountPaise) {
    payment.status =
      gatewayRefund.status === 'processed' ? PaymentStatus.REFUNDED : PaymentStatus.REFUND_PENDING;
    await payment.save();
    order.status = CustomerOrderStatus.REFUNDED;
    order.countsTowardThreshold = false;
    await order.save();
  }

  await sendNotification({
    userId: order.customerId.toString(),
    type: NotificationType.REFUND_PROCESSED,
    title: 'Refund Initiated',
    body: `Refund of ${formatPaiseToInr(refundAmount)} for order ${order.orderNumber} (${params.reason}) has been processed.`,
    data: {
      orderId: order._id.toString(),
      refundId: refund._id.toString(),
      amountPaise: refundAmount,
    },
  });

  return refund;
}

export async function finalizeCapturedPayment(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature?: string;
  method?: string;
  webhookEventId?: string;
  actorUserId?: string;
}) {
  const outcome = await runInTransaction(async (session) => {
    const payment = await PaymentModel.findOne(
      { razorpayOrderId: params.razorpayOrderId },
      null,
      sessionOpts(session),
    );
    if (!payment) {
      throw new NotFoundError('Payment record not found for Razorpay order');
    }

    if (params.actorUserId && payment.customerId.toString() !== params.actorUserId) {
      throw new ForbiddenError('Payment does not belong to authenticated customer');
    }

    // Idempotency guard for duplicate webhook or verify retry
    if (params.webhookEventId && payment.processedWebhookEventIds.includes(params.webhookEventId)) {
      const existingOrder = await CustomerOrderModel.findById(
        payment.customerOrderId,
        null,
        sessionOpts(session),
      );
      const existingPool = await OrderPoolModel.findById(
        payment.poolId,
        null,
        sessionOpts(session),
      );
      return {
        alreadyProcessed: true,
        payment,
        order: existingOrder,
        pool: existingPool,
        thresholdJustReached: false,
        deliveryRebates: [] as Array<{ customerId: string; orderId: string; rebatePaise: number }>,
      };
    }

    if (payment.status === PaymentStatus.CAPTURED) {
      if (params.webhookEventId) {
        await PaymentModel.updateOne(
          { _id: payment._id },
          { $addToSet: { processedWebhookEventIds: params.webhookEventId } },
          sessionOpts(session),
        );
      }
      const existingOrder = await CustomerOrderModel.findById(
        payment.customerOrderId,
        null,
        sessionOpts(session),
      );
      const existingPool = await OrderPoolModel.findById(
        payment.poolId,
        null,
        sessionOpts(session),
      );
      return {
        alreadyProcessed: true,
        payment,
        order: existingOrder,
        pool: existingPool,
        thresholdJustReached: false,
        deliveryRebates: [] as Array<{ customerId: string; orderId: string; rebatePaise: number }>,
      };
    }

    const order = await CustomerOrderModel.findById(
      payment.customerOrderId,
      null,
      sessionOpts(session),
    );
    if (!order) {
      throw new NotFoundError('Associated customer order not found');
    }

    // Atomic conditional pool join: checks open status, unique participant, and capacity < maxParticipants
    const updatedPool = await OrderPoolModel.findOneAndUpdate(
      {
        _id: order.poolId,
        status: { $in: [PoolStatus.OPEN, PoolStatus.THRESHOLD_REACHED] },
        closesAt: { $gt: new Date() },
        participantUserIds: { $ne: order.customerId },
        $expr: { $lt: ['$participantCount', '$maxParticipants'] },
      },
      {
        $inc: {
          confirmedAmountPaise: order.subtotalPaise,
          pendingAmountPaise: -order.subtotalPaise,
          participantCount: 1,
        },
        $addToSet: { participantUserIds: order.customerId },
      },
      { new: true, ...sessionOpts(session) },
    );

    if (!updatedPool) {
      // Pool closed, expired, full, or user already joined via concurrent race!
      // Capture record & trigger safe automatic refund outside or throw conflict
      throw new ConflictError(
        'Pool closed, expired, or reached capacity before payment completed. No confirmed contribution was added.',
        'POOL_JOIN_CONFLICT',
      );
    }

    if (updatedPool.pendingAmountPaise < 0) {
      updatedPool.pendingAmountPaise = 0;
    }

    // Deduct stock atomically for items
    const orderItems = await OrderItemModel.find(
      { customerOrderId: order._id },
      null,
      sessionOpts(session),
    );
    for (const item of orderItems) {
      if (item.variationId) {
        const res = await ProductModel.updateOne(
          {
            _id: item.productId,
            variations: {
              $elemMatch: {
                variationId: item.variationId,
                stockQuantity: { $gte: item.quantity },
              },
            },
          },
          { $inc: { 'variations.$.stockQuantity': -item.quantity } },
          sessionOpts(session),
        );
        if (res.modifiedCount === 0) {
          throw new ConflictError(`${item.productName} went out of stock`);
        }
      } else {
        const res = await ProductModel.updateOne(
          { _id: item.productId, stockQuantity: { $gte: item.quantity } },
          { $inc: { stockQuantity: -item.quantity } },
          sessionOpts(session),
        );
        if (res.modifiedCount === 0) {
          throw new ConflictError(`${item.productName} went out of stock`);
        }
      }
    }

    // Check threshold transition
    let thresholdJustReached = false;
    const deliveryRebates: Array<{ customerId: string; orderId: string; rebatePaise: number }> = [];

    if (
      updatedPool.confirmedAmountPaise >= updatedPool.minThresholdPaise &&
      updatedPool.status === PoolStatus.OPEN
    ) {
      updatedPool.status = PoolStatus.THRESHOLD_REACHED;
      updatedPool.deliveryEligible = true;
      updatedPool.thresholdReachedAt = new Date();
      thresholdJustReached = true;
    }
    await updatedPool.save(sessionOpts(session));

    // Update payment & order
    payment.status = PaymentStatus.CAPTURED;
    payment.razorpayPaymentId = params.razorpayPaymentId;
    if (params.razorpaySignature) payment.razorpaySignature = params.razorpaySignature;
    if (params.method) payment.method = params.method;
    payment.capturedAt = new Date();
    if (params.webhookEventId) {
      payment.processedWebhookEventIds.push(params.webhookEventId);
    }
    await payment.save(sessionOpts(session));

    order.status = CustomerOrderStatus.JOINED_POOL;
    order.countsTowardThreshold = true;
    order.paidAt = new Date();
    await order.save(sessionOpts(session));

    // If threshold just reached, credit excess delivery fee paid by earlier participants
    if (thresholdJustReached) {
      const priorOrders = await CustomerOrderModel.find(
        {
          poolId: updatedPool._id,
          status: CustomerOrderStatus.JOINED_POOL,
          deliveryFeePaise: { $gt: updatedPool.pooledDeliveryFeePaise },
          deliveryFeeRefundedPaise: 0,
        },
        null,
        sessionOpts(session),
      );

      for (const prior of priorOrders) {
        const rebate = prior.deliveryFeePaise - updatedPool.pooledDeliveryFeePaise;
        if (rebate > 0) {
          prior.deliveryFeeRefundedPaise = rebate;
          await prior.save(sessionOpts(session));
          await UserModel.findByIdAndUpdate(
            prior.customerId,
            { $inc: { rewardCreditPaise: rebate } },
            sessionOpts(session),
          );
          deliveryRebates.push({
            customerId: prior.customerId.toString(),
            orderId: prior._id.toString(),
            rebatePaise: rebate,
          });
        }
      }
    }

    // Clear customer cart after confirmed checkout
    await CartModel.findOneAndUpdate(
      { userId: order.customerId },
      { $set: { items: [] }, $unset: { merchantId: 1 } },
      sessionOpts(session),
    );

    return {
      alreadyProcessed: false,
      payment,
      order,
      pool: updatedPool,
      thresholdJustReached,
      deliveryRebates,
    };
  });

  if (!outcome.alreadyProcessed && outcome.pool && outcome.order) {
    const pool = outcome.pool;
    const order = outcome.order;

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
        minThresholdPaise: pool.minThresholdPaise,
        participantCount: pool.participantCount,
        deliveryEligible: pool.deliveryEligible,
        closesAt: pool.closesAt,
      },
    });

    emitUserEvent(order.customerId.toString(), 'order:updated', {
      orderId: order._id.toString(),
      status: order.status,
      poolId: pool._id.toString(),
    });

    await sendNotification({
      userId: order.customerId.toString(),
      type: NotificationType.PAYMENT_SUCCESSFUL,
      title: 'Payment Confirmed & Joined Pool',
      body: `Paid ${formatPaiseToInr(order.totalPayablePaise)} for ${order.orderNumber}. You are in pool ${pool.poolCode}!`,
      data: { poolId: pool._id.toString(), orderId: order._id.toString() },
    });

    const otherParticipants = pool.participantUserIds
      .map((id) => id.toString())
      .filter((uid) => uid !== order.customerId.toString());

    if (otherParticipants.length > 0) {
      await notifyPoolParticipants(otherParticipants, {
        type: NotificationType.NEW_PARTICIPANT_JOINED,
        title: 'A neighbour joined your pool!',
        body: `Pool ${pool.poolCode} is now at ${formatPaiseToInr(pool.confirmedAmountPaise)} (${pool.participantCount} neighbours).`,
        data: { poolId: pool._id.toString() },
      });
    }

    if (outcome.thresholdJustReached) {
      await notifyPoolParticipants(pool.participantUserIds, {
        type: NotificationType.THRESHOLD_REACHED,
        title: 'Pool Threshold Reached! Savings Unlocked',
        body: `Pool ${pool.poolCode} crossed ${formatPaiseToInr(pool.minThresholdPaise)}! Pooled delivery savings are now active.`,
        data: { poolId: pool._id.toString() },
      });
    }

    await recordAuditLog({
      actorUserId: order.customerId.toString(),
      action: 'PAYMENT_CAPTURED',
      entityType: 'Payment',
      entityId: outcome.payment._id.toString(),
      metadata: {
        orderId: order._id.toString(),
        poolId: pool._id.toString(),
        amountPaise: outcome.payment.amountPaise,
      },
    });
  }

  return outcome;
}

export async function verifyCheckoutAndCapture(params: {
  userId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
  method?: string;
}) {
  const valid = paymentGateway.verifyCheckoutSignature({
    razorpayOrderId: params.razorpayOrderId,
    razorpayPaymentId: params.razorpayPaymentId,
    razorpaySignature: params.razorpaySignature,
  });

  if (!valid) {
    logger.warn({ razorpayOrderId: params.razorpayOrderId }, 'Invalid Razorpay signature attempt');
    throw new BadRequestError('Invalid Razorpay payment signature', 'INVALID_PAYMENT_SIGNATURE');
  }

  return finalizeCapturedPayment({
    razorpayOrderId: params.razorpayOrderId,
    razorpayPaymentId: params.razorpayPaymentId,
    razorpaySignature: params.razorpaySignature,
    method: params.method,
    actorUserId: params.userId,
  });
}

export async function markPaymentFailed(params: {
  razorpayOrderId: string;
  reason: string;
  userId?: string;
  webhookEventId?: string;
}) {
  const payment = await PaymentModel.findOne({ razorpayOrderId: params.razorpayOrderId });
  if (!payment) throw new NotFoundError('Payment record not found');

  if (params.userId && payment.customerId.toString() !== params.userId) {
    throw new ForbiddenError('Not authorized to update this payment');
  }

  if (payment.status === PaymentStatus.CAPTURED) {
    throw new ConflictError('Cannot mark a captured payment as failed');
  }

  if (params.webhookEventId && payment.processedWebhookEventIds.includes(params.webhookEventId)) {
    return { alreadyProcessed: true, payment };
  }

  if (payment.status !== PaymentStatus.FAILED) {
    payment.status = PaymentStatus.FAILED;
    payment.failureReason = params.reason;
    if (params.webhookEventId) payment.processedWebhookEventIds.push(params.webhookEventId);
    await payment.save();

    const order = await CustomerOrderModel.findById(payment.customerOrderId);
    if (order && order.status === CustomerOrderStatus.PENDING_PAYMENT) {
      order.status = CustomerOrderStatus.PAYMENT_FAILED;
      order.countsTowardThreshold = false;
      await order.save();

      await OrderPoolModel.findByIdAndUpdate(order.poolId, {
        $inc: { pendingAmountPaise: -order.subtotalPaise },
      });

      await sendNotification({
        userId: order.customerId.toString(),
        type: NotificationType.PAYMENT_FAILED,
        title: 'Payment Failed',
        body: `Payment for order ${order.orderNumber} failed (${params.reason}). Unpaid orders do not count toward the pool.`,
        data: { orderId: order._id.toString(), poolId: order.poolId.toString() },
      });
    }
  }

  return { alreadyProcessed: false, payment };
}

export async function processRazorpayWebhook(params: {
  rawBody: Buffer;
  signature: string;
  eventId: string;
  payload: {
    event: string;
    payload?: {
      payment?: {
        entity?: {
          id?: string;
          order_id?: string;
          method?: string;
          error_description?: string;
        };
      };
      refund?: {
        entity?: {
          id?: string;
          payment_id?: string;
          status?: string;
        };
      };
    };
  };
}) {
  const valid = paymentGateway.verifyWebhookSignature(params.rawBody, params.signature);
  if (!valid) {
    throw new BadRequestError('Invalid webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
  }

  const eventName = params.payload.event;
  const paymentEntity = params.payload.payload?.payment?.entity;

  if (eventName === 'payment.captured' && paymentEntity?.order_id && paymentEntity.id) {
    const result = await finalizeCapturedPayment({
      razorpayOrderId: paymentEntity.order_id,
      razorpayPaymentId: paymentEntity.id,
      method: paymentEntity.method,
      webhookEventId: params.eventId,
    });
    return { handled: true, event: eventName, alreadyProcessed: result.alreadyProcessed };
  }

  if (eventName === 'payment.failed' && paymentEntity?.order_id) {
    const result = await markPaymentFailed({
      razorpayOrderId: paymentEntity.order_id,
      reason: paymentEntity.error_description ?? 'Gateway payment failure',
      webhookEventId: params.eventId,
    });
    return { handled: true, event: eventName, alreadyProcessed: result.alreadyProcessed };
  }

  if (eventName === 'refund.processed' && params.payload.payload?.refund?.entity?.id) {
    await RefundModel.findOneAndUpdate(
      { razorpayRefundId: params.payload.payload.refund.entity.id },
      { $set: { status: RefundStatus.PROCESSED, processedAt: new Date() } },
    );
    return { handled: true, event: eventName, alreadyProcessed: false };
  }

  return { handled: false, event: eventName, alreadyProcessed: false };
}
