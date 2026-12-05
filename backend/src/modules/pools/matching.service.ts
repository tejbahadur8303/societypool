import crypto from 'node:crypto';
import { Types, type ClientSession } from 'mongoose';
import { env } from '../../config/env.js';
import { AddressModel, type IAddress } from '../../models/address.model.js';
import { CartModel } from '../../models/cart.model.js';
import { CommunityModel } from '../../models/community.model.js';
import { CustomerOrderModel, type ICustomerOrder } from '../../models/customerOrder.model.js';
import { MembershipModel } from '../../models/membership.model.js';
import { MerchantModel, type IMerchant } from '../../models/merchant.model.js';
import { OrderItemModel } from '../../models/orderItem.model.js';
import { OrderPoolModel, type IOrderPool } from '../../models/orderPool.model.js';
import { PaymentModel } from '../../models/payment.model.js';
import { ProductModel } from '../../models/product.model.js';
import {
  CustomerOrderStatus,
  MembershipStatus,
  PaymentStatus,
  PoolStatus,
  VerificationStatus,
} from '../../types/enums.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../utils/errors.js';
import { calculateTaxPaise } from '../../utils/money.js';
import { runInTransaction } from '../../utils/transactions.js';
import { paymentGateway } from '../payments/razorpay.provider.js';

export interface MatchingInput {
  customerId: string;
  communityId: string;
  merchantId: string;
  addressId: string;
  targetPoolId?: string;
  createNewPool?: boolean;
  windowMinutes?: number;
  notes?: string;
}

export interface MatchingResult {
  pool: IOrderPool;
  order: ICustomerOrder;
  payment: {
    paymentId: string;
    razorpayOrderId: string;
    razorpayKeyId: string;
    amountPaise: number;
    currency: 'INR';
    mode: 'mock' | 'live';
  };
  isNewPool: boolean;
}

function generateCode(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function sessionOpts(session: ClientSession | null) {
  return session ? { session } : {};
}

export async function findCompatiblePools(params: {
  communityId: string;
  merchantId: string;
  customerId?: string;
}) {
  const now = new Date();
  const pools = await OrderPoolModel.find({
    communityId: new Types.ObjectId(params.communityId),
    merchantId: new Types.ObjectId(params.merchantId),
    status: { $in: [PoolStatus.OPEN, PoolStatus.THRESHOLD_REACHED] },
    closesAt: { $gt: now },
    paymentCutoffAt: { $gt: now },
  })
    .sort({ confirmedAmountPaise: -1, closesAt: 1 })
    .lean();

  return pools.filter((pool) => {
    if (pool.participantCount >= pool.maxParticipants) return false;
    if (
      params.customerId &&
      pool.participantUserIds.some((uid) => uid.toString() === params.customerId)
    ) {
      return false;
    }
    return true;
  });
}

async function verifyCustomerAndMerchantEligibility(
  input: MatchingInput,
  session: ClientSession | null,
): Promise<{
  merchant: IMerchant;
  address: IAddress;
}> {
  const [community, membership, merchant, address] = await Promise.all([
    CommunityModel.findById(input.communityId, null, sessionOpts(session)),
    MembershipModel.findOne(
      {
        userId: input.customerId,
        communityId: input.communityId,
        status: MembershipStatus.APPROVED,
      },
      null,
      sessionOpts(session),
    ),
    MerchantModel.findById(input.merchantId, null, sessionOpts(session)),
    AddressModel.findOne(
      { _id: input.addressId, userId: input.customerId },
      null,
      sessionOpts(session),
    ),
  ]);

  if (!community || !community.isActive || community.verificationStatus !== VerificationStatus.VERIFIED) {
    throw new NotFoundError('Selected community is unavailable or unverified');
  }

  if (!membership) {
    throw new ForbiddenError('You must be an approved member of this community to join a pool');
  }

  if (!merchant || !merchant.isActive || merchant.verificationStatus !== VerificationStatus.VERIFIED) {
    throw new NotFoundError('Merchant is unavailable or unverified');
  }

  if (!merchant.isDeliveryAvailable || !merchant.operatingHours.isOpenNow) {
    throw new BadRequestError(`${merchant.name} is not accepting pooled orders right now`);
  }

  const servesCommunity =
    merchant.servedCommunityIds.length === 0 ||
    merchant.servedCommunityIds.some((cid) => cid.toString() === input.communityId);

  if (!servesCommunity) {
    throw new BadRequestError(`${merchant.name} does not deliver to ${community.name}`);
  }

  if (!address) {
    throw new NotFoundError('Delivery address not found');
  }

  return { merchant, address };
}

/**
 * Deterministic Smart Pooling Engine:
 * 1. Validates customer membership, merchant eligibility, capacity, and delivery window.
 * 2. Finds compatible open pool (or creates one cleanly if permitted).
 * 3. Recomputes authoritative item prices, GST, and delivery fee on the backend.
 * 4. Creates CustomerOrder (PENDING_PAYMENT), OrderItems, and Razorpay Order atomically.
 * 5. Tracks pendingAmountPaise separately; confirmedAmountPaise updates ONLY upon verified payment.
 */
export async function matchAndCreatePooledCheckout(input: MatchingInput): Promise<MatchingResult> {
  const checkoutData = await runInTransaction(async (session) => {
    const { merchant, address } = await verifyCustomerAndMerchantEligibility(input, session);

    const cart = await CartModel.findOne({ userId: input.customerId }, null, sessionOpts(session));
    if (!cart || cart.items.length === 0) {
      throw new BadRequestError('Your shopping cart is empty');
    }

    if (!cart.merchantId || cart.merchantId.toString() !== merchant._id.toString()) {
      throw new ConflictError(
        'Cart items belong to a different merchant than the selected pool',
        'CART_MERCHANT_MISMATCH',
      );
    }

    // Revalidate products, stock, and authoritative server-side prices
    let subtotalPaise = 0;
    let taxPaise = 0;
    const validatedItems: Array<{
      productId: Types.ObjectId;
      variationId?: string;
      variationLabel?: string;
      productName: string;
      unitPricePaise: number;
      quantity: number;
      gstRateBps: number;
      taxPaise: number;
      lineTotalPaise: number;
      imageUrl?: string;
    }> = [];

    for (const cartItem of cart.items) {
      const product = await ProductModel.findById(cartItem.productId, null, sessionOpts(session));
      if (!product || !product.isAvailable) {
        throw new BadRequestError(`${cartItem.productName} is no longer available`);
      }
      if (product.merchantId.toString() !== merchant._id.toString()) {
        throw new BadRequestError(`${product.name} does not belong to ${merchant.name}`);
      }

      let unitPricePaise = product.pricePaise;
      let variationLabel = cartItem.variationLabel;
      let availableStock = product.stockQuantity;

      if (cartItem.variationId) {
        const variation = product.variations.find((v) => v.variationId === cartItem.variationId);
        if (!variation || !variation.isAvailable) {
          throw new BadRequestError(
            `${product.name} (${cartItem.variationLabel ?? ''}) is no longer available`,
          );
        }
        unitPricePaise = variation.pricePaise;
        variationLabel = variation.label;
        availableStock = variation.stockQuantity;
      }

      if (cartItem.quantity > availableStock) {
        throw new BadRequestError(
          `Insufficient stock for ${product.name}. Only ${availableStock} left.`,
        );
      }

      const lineSubtotal = unitPricePaise * cartItem.quantity;
      const lineTax = calculateTaxPaise(lineSubtotal, product.gstRateBps);
      subtotalPaise += lineSubtotal;
      taxPaise += lineTax;

      validatedItems.push({
        productId: product._id,
        variationId: cartItem.variationId,
        variationLabel,
        productName: product.name,
        unitPricePaise,
        quantity: cartItem.quantity,
        gstRateBps: product.gstRateBps,
        taxPaise: lineTax,
        lineTotalPaise: lineSubtotal + lineTax,
        imageUrl: product.imageUrl,
      });
    }

    const now = new Date();
    let pool: IOrderPool | null = null;
    let isNewPool = false;

    if (input.targetPoolId) {
      pool = await OrderPoolModel.findOne(
        {
          _id: input.targetPoolId,
          communityId: input.communityId,
          merchantId: merchant._id,
          status: { $in: [PoolStatus.OPEN, PoolStatus.THRESHOLD_REACHED] },
          closesAt: { $gt: now },
          paymentCutoffAt: { $gt: now },
        },
        null,
        sessionOpts(session),
      );
      if (!pool) {
        throw new BadRequestError('Target pool is closed, expired, or incompatible');
      }
    } else if (!input.createNewPool) {
      const compatible = await OrderPoolModel.find(
        {
          communityId: input.communityId,
          merchantId: merchant._id,
          status: { $in: [PoolStatus.OPEN, PoolStatus.THRESHOLD_REACHED] },
          closesAt: { $gt: now },
          paymentCutoffAt: { $gt: now },
          participantUserIds: { $ne: new Types.ObjectId(input.customerId) },
        },
        null,
        sessionOpts(session),
      )
        .sort({ confirmedAmountPaise: -1, closesAt: 1 })
        .limit(5);

      pool = compatible.find((p) => p.participantCount < p.maxParticipants) ?? null;
    }

    if (pool) {
      if (pool.participantCount >= pool.maxParticipants) {
        throw new ConflictError('This pool has reached maximum participant capacity');
      }

      const existingOrder = await CustomerOrderModel.findOne(
        {
          poolId: pool._id,
          customerId: input.customerId,
          status: {
            $nin: [
              CustomerOrderStatus.CANCELLED,
              CustomerOrderStatus.PAYMENT_FAILED,
              CustomerOrderStatus.REFUNDED,
            ],
          },
        },
        null,
        sessionOpts(session),
      );

      if (existingOrder) {
        if (existingOrder.status === CustomerOrderStatus.PENDING_PAYMENT) {
          // Reuse existing unpaid attempt cleanly by cancelling previous unpaid attempt
          existingOrder.status = CustomerOrderStatus.CANCELLED;
          existingOrder.cancelledReason = 'Replaced by new checkout attempt';
          await existingOrder.save(sessionOpts(session));
          await OrderPoolModel.findByIdAndUpdate(
            pool._id,
            { $inc: { pendingAmountPaise: -existingOrder.subtotalPaise } },
            sessionOpts(session),
          );
        } else {
          throw new ConflictError(
            'You have already joined this pool with a confirmed order',
            'ALREADY_IN_POOL',
          );
        }
      }
    } else {
      // Check merchant concurrent pool capacity & delivery capacity
      const activePoolsCount = await OrderPoolModel.countDocuments({
        merchantId: merchant._id,
        status: {
          $in: [
            PoolStatus.OPEN,
            PoolStatus.THRESHOLD_REACHED,
            PoolStatus.PAYMENT_PENDING,
            PoolStatus.CONFIRMED,
            PoolStatus.PREPARING,
          ],
        },
      });

      if (activePoolsCount >= merchant.maxConcurrentPools) {
        throw new ConflictError(
          `${merchant.name} is currently at maximum concurrent pool capacity. Please join an open pool or try shortly.`,
        );
      }

      const windowMinutes = input.windowMinutes ?? merchant.defaultPoolWindowMinutes;
      const closesAt = new Date(now.getTime() + windowMinutes * 60 * 1000);
      const paymentCutoffAt = new Date(closesAt.getTime() - 2 * 60 * 1000);
      const deliveryWindowStart = new Date(
        closesAt.getTime() + merchant.estimatedPrepMinutes * 60 * 1000,
      );
      const deliveryWindowEnd = new Date(deliveryWindowStart.getTime() + 25 * 60 * 1000);

      const createdPools = await OrderPoolModel.create(
        [
          {
            poolCode: generateCode('SP'),
            communityId: new Types.ObjectId(input.communityId),
            merchantId: merchant._id,
            creatorUserId: new Types.ObjectId(input.customerId),
            status: PoolStatus.OPEN,
            minThresholdPaise: merchant.minPoolThresholdPaise,
            confirmedAmountPaise: 0,
            pendingAmountPaise: 0,
            participantCount: 0,
            participantUserIds: [],
            maxParticipants: merchant.maxPoolParticipants,
            baseDeliveryFeePaise: merchant.baseDeliveryFeePaise,
            pooledDeliveryFeePaise: merchant.pooledDeliveryFeePaise,
            deliveryEligible: false,
            openedAt: now,
            closesAt,
            paymentCutoffAt,
            deliveryWindowStart,
            deliveryWindowEnd,
          },
        ],
        sessionOpts(session),
      );
      pool = createdPools[0];
      isNewPool = true;
    }

    // Delivery capacity check on the pool's window
    const deliveryUnitsInPool = await CustomerOrderModel.countDocuments({
      poolId: pool._id,
      status: {
        $in: [
          CustomerOrderStatus.JOINED_POOL,
          CustomerOrderStatus.CONFIRMED,
          CustomerOrderStatus.PREPARING,
        ],
      },
    });
    if (deliveryUnitsInPool >= merchant.deliveryCapacityPerWindow) {
      throw new ConflictError('Delivery window capacity reached for this pool');
    }

    // Authoritative fee calculation:
    // If pool + this order meets threshold, customer gets pooled delivery rate immediately;
    // otherwise pays baseDeliveryFeePaise (excess automatically credited/refunded once pool reaches threshold).
    const willReachThreshold =
      pool.confirmedAmountPaise + subtotalPaise >= pool.minThresholdPaise;
    const deliveryFeePaise = willReachThreshold
      ? pool.pooledDeliveryFeePaise
      : pool.baseDeliveryFeePaise;
    const estimatedSavingsPaise = Math.max(0, pool.baseDeliveryFeePaise - pool.pooledDeliveryFeePaise);
    const totalPayablePaise = subtotalPaise + taxPaise + deliveryFeePaise;

    const orderNumber = generateCode('ORD');
    const createdOrders = await CustomerOrderModel.create(
      [
        {
          orderNumber,
          poolId: pool._id,
          communityId: new Types.ObjectId(input.communityId),
          merchantId: merchant._id,
          customerId: new Types.ObjectId(input.customerId),
          addressId: address._id,
          deliveryAddressSnapshot: {
            label: address.label,
            recipientName: address.recipientName,
            phone: address.phone,
            flatOrRoom: address.flatOrRoom,
            buildingOrBlock: address.buildingOrBlock,
            streetLine: address.streetLine,
            city: address.city,
            pincode: address.pincode,
            deliveryInstructions: address.deliveryInstructions,
          },
          status: CustomerOrderStatus.PENDING_PAYMENT,
          subtotalPaise,
          taxPaise,
          discountPaise: 0,
          deliveryFeePaise,
          totalPayablePaise,
          estimatedSavingsPaise,
          countsTowardThreshold: false,
          notes: input.notes,
        },
      ],
      sessionOpts(session),
    );
    const order = createdOrders[0];

    await OrderItemModel.create(
      validatedItems.map((item) => ({
        ...item,
        customerOrderId: order._id,
        poolId: pool!._id,
        merchantId: merchant._id,
        customerId: new Types.ObjectId(input.customerId),
      })),
      sessionOpts(session),
    );

    // Only increment pendingAmountPaise here — NEVER confirmedAmountPaise until payment verifies!
    await OrderPoolModel.findByIdAndUpdate(
      pool._id,
      { $inc: { pendingAmountPaise: subtotalPaise } },
      sessionOpts(session),
    );

    return {
      pool,
      order,
      isNewPool,
      totalPayablePaise,
    };
  });

  // Create Razorpay order outside the DB lock
  const gatewayOrder = await paymentGateway.createOrder({
    amountPaise: checkoutData.totalPayablePaise,
    receipt: checkoutData.order.orderNumber,
    notes: {
      customerOrderId: checkoutData.order._id.toString(),
      poolId: checkoutData.pool._id.toString(),
      customerId: input.customerId,
    },
  });

  const payment = await PaymentModel.create({
    customerOrderId: checkoutData.order._id,
    poolId: checkoutData.pool._id,
    customerId: new Types.ObjectId(input.customerId),
    merchantId: checkoutData.order.merchantId,
    gateway: 'RAZORPAY',
    razorpayOrderId: gatewayOrder.razorpayOrderId,
    amountPaise: gatewayOrder.amountPaise,
    currency: 'INR',
    status: PaymentStatus.CREATED,
  });

  return {
    pool: checkoutData.pool,
    order: checkoutData.order,
    isNewPool: checkoutData.isNewPool,
    payment: {
      paymentId: payment._id.toString(),
      razorpayOrderId: payment.razorpayOrderId,
      razorpayKeyId: env.RAZORPAY_KEY_ID,
      amountPaise: payment.amountPaise,
      currency: 'INR',
      mode: gatewayOrder.mode,
    },
  };
}
