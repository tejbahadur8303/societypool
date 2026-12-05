import { Types } from 'mongoose';
import { CartModel, type ICart } from '../../models/cart.model.js';
import { MerchantModel } from '../../models/merchant.model.js';
import { OrderPoolModel } from '../../models/orderPool.model.js';
import { ProductModel } from '../../models/product.model.js';
import { PoolStatus } from '../../types/enums.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { calculateTaxPaise } from '../../utils/money.js';

export interface CartSummary {
  cartId?: string;
  merchantId?: string;
  merchantName?: string;
  communityId?: string;
  items: Array<{
    productId: string;
    variationId?: string;
    variationLabel?: string;
    productName: string;
    unitPricePaise: number;
    gstRateBps: number;
    quantity: number;
    lineSubtotalPaise: number;
    lineTaxPaise: number;
    imageUrl?: string;
  }>;
  subtotalPaise: number;
  taxPaise: number;
  discountPaise: number;
  baseDeliveryFeePaise: number;
  pooledDeliveryFeePaise: number;
  deliveryFeePaise: number;
  potentialDeliverySavingsPaise: number;
  totalPayablePaise: number;
  poolEligibility: {
    eligible: boolean;
    minThresholdPaise: number;
    compatibleOpenPoolId?: string;
    compatiblePoolConfirmedPaise?: number;
    amountNeededForPoolFreeDeliveryPaise: number;
  };
}

export async function buildCartSummary(
  cart: ICart | null,
  targetPoolId?: string,
): Promise<CartSummary> {
  if (!cart || !cart.merchantId || cart.items.length === 0) {
    return {
      items: [],
      subtotalPaise: 0,
      taxPaise: 0,
      discountPaise: 0,
      baseDeliveryFeePaise: 0,
      pooledDeliveryFeePaise: 0,
      deliveryFeePaise: 0,
      potentialDeliverySavingsPaise: 0,
      totalPayablePaise: 0,
      poolEligibility: {
        eligible: false,
        minThresholdPaise: 0,
        amountNeededForPoolFreeDeliveryPaise: 0,
      },
    };
  }

  const merchant = await MerchantModel.findById(cart.merchantId).lean();
  const minThresholdPaise = merchant?.minPoolThresholdPaise ?? 20000;
  const baseDeliveryFeePaise = merchant?.baseDeliveryFeePaise ?? 3000;
  const pooledDeliveryFeePaise = merchant?.pooledDeliveryFeePaise ?? 0;

  let subtotalPaise = 0;
  let taxPaise = 0;

  const items = cart.items.map((item) => {
    const lineSubtotalPaise = item.unitPricePaise * item.quantity;
    const lineTaxPaise = calculateTaxPaise(lineSubtotalPaise, item.gstRateBps);
    subtotalPaise += lineSubtotalPaise;
    taxPaise += lineTaxPaise;
    return {
      productId: item.productId.toString(),
      variationId: item.variationId,
      variationLabel: item.variationLabel,
      productName: item.productName,
      unitPricePaise: item.unitPricePaise,
      gstRateBps: item.gstRateBps,
      quantity: item.quantity,
      lineSubtotalPaise,
      lineTaxPaise,
      imageUrl: item.imageUrl,
    };
  });

  // Check compatible pool if communityId is present
  let activePool = null;
  if (targetPoolId && Types.ObjectId.isValid(targetPoolId)) {
    activePool = await OrderPoolModel.findOne({
      _id: targetPoolId,
      merchantId: cart.merchantId,
      status: { $in: [PoolStatus.OPEN, PoolStatus.THRESHOLD_REACHED] },
      closesAt: { $gt: new Date() },
    }).lean();
  } else if (cart.communityId) {
    activePool = await OrderPoolModel.findOne({
      communityId: cart.communityId,
      merchantId: cart.merchantId,
      status: { $in: [PoolStatus.OPEN, PoolStatus.THRESHOLD_REACHED] },
      closesAt: { $gt: new Date() },
    })
      .sort({ confirmedAmountPaise: -1 })
      .lean();
  }

  const currentConfirmed = activePool?.confirmedAmountPaise ?? 0;
  const projectedWithCart = currentConfirmed + subtotalPaise;
  const thresholdReachedWithCart = projectedWithCart >= minThresholdPaise;
  const deliveryFeePaise = thresholdReachedWithCart
    ? pooledDeliveryFeePaise
    : baseDeliveryFeePaise;
  const potentialDeliverySavingsPaise = Math.max(0, baseDeliveryFeePaise - pooledDeliveryFeePaise);
  const amountNeeded = Math.max(0, minThresholdPaise - projectedWithCart);
  const discountPaise = 0;
  const totalPayablePaise = subtotalPaise + taxPaise + deliveryFeePaise - discountPaise;

  return {
    cartId: cart._id.toString(),
    merchantId: cart.merchantId.toString(),
    merchantName: merchant?.name,
    communityId: cart.communityId?.toString(),
    items,
    subtotalPaise,
    taxPaise,
    discountPaise,
    baseDeliveryFeePaise,
    pooledDeliveryFeePaise,
    deliveryFeePaise,
    potentialDeliverySavingsPaise,
    totalPayablePaise,
    poolEligibility: {
      eligible: Boolean(merchant?.isDeliveryAvailable && merchant?.isActive),
      minThresholdPaise,
      compatibleOpenPoolId: activePool?._id.toString(),
      compatiblePoolConfirmedPaise: currentConfirmed,
      amountNeededForPoolFreeDeliveryPaise: amountNeeded,
    },
  };
}

export async function addOrUpdateCartItem(params: {
  userId: string;
  communityId?: string;
  productId: string;
  variationId?: string;
  quantity: number;
  replaceMerchant?: boolean;
}): Promise<CartSummary> {
  if (!Number.isInteger(params.quantity) || params.quantity < 1 || params.quantity > 99) {
    throw new BadRequestError('Quantity must be an integer between 1 and 99');
  }

  const product = await ProductModel.findById(params.productId);
  if (!product) {
    throw new NotFoundError('Product not found');
  }
  if (!product.isAvailable) {
    throw new BadRequestError(`${product.name} is currently unavailable`);
  }

  let unitPricePaise = product.pricePaise;
  let variationLabel: string | undefined;
  let stockAvailable = product.stockQuantity;

  if (params.variationId) {
    const variation = product.variations.find((v) => v.variationId === params.variationId);
    if (!variation || !variation.isAvailable) {
      throw new BadRequestError('Selected product variation is unavailable');
    }
    unitPricePaise = variation.pricePaise;
    variationLabel = variation.label;
    stockAvailable = variation.stockQuantity;
  }

  if (params.quantity > stockAvailable) {
    throw new BadRequestError(
      `Only ${stockAvailable} unit(s) of ${product.name} available in stock`,
    );
  }

  let cart = await CartModel.findOne({ userId: params.userId });
  if (!cart) {
    cart = new CartModel({
      userId: new Types.ObjectId(params.userId),
      communityId: params.communityId ? new Types.ObjectId(params.communityId) : undefined,
      merchantId: product.merchantId,
      items: [],
    });
  }

  // Enforce single-merchant rule per pool cart
  if (
    cart.merchantId &&
    cart.items.length > 0 &&
    cart.merchantId.toString() !== product.merchantId.toString()
  ) {
    if (!params.replaceMerchant) {
      throw new ConflictError(
        'Your cart already contains items from another merchant. Clear cart or pass replaceMerchant=true to switch shops.',
        'CART_MERCHANT_MISMATCH',
      );
    }
    cart.items = [];
  }

  cart.merchantId = product.merchantId;
  if (params.communityId) {
    cart.communityId = new Types.ObjectId(params.communityId);
  }

  const existingIndex = cart.items.findIndex(
    (item) =>
      item.productId.toString() === product._id.toString() &&
      (item.variationId ?? undefined) === (params.variationId ?? undefined),
  );

  if (existingIndex >= 0) {
    cart.items[existingIndex].quantity = params.quantity;
    cart.items[existingIndex].unitPricePaise = unitPricePaise;
    cart.items[existingIndex].productName = product.name;
  } else {
    cart.items.push({
      productId: product._id,
      variationId: params.variationId,
      variationLabel,
      productName: product.name,
      unitPricePaise,
      gstRateBps: product.gstRateBps,
      quantity: params.quantity,
      imageUrl: product.imageUrl,
    });
  }

  await cart.save();
  return buildCartSummary(cart);
}
