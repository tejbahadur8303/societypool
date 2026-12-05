import crypto from 'node:crypto';
import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { MerchantModel } from '../../models/merchant.model.js';
import { ProductModel } from '../../models/product.model.js';
import { UserRole } from '../../types/enums.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ForbiddenError, NotFoundError } from '../../utils/errors.js';

export const productsRouter = Router();

const listProductsQuery = z.object({
  merchantId: z.string().optional(),
  categoryName: z.string().optional(),
  search: z.string().optional(),
  dailyEssentials: z.enum(['true', 'false']).optional(),
  featuredOffers: z.enum(['true', 'false']).optional(),
  includeUnavailable: z.enum(['true', 'false']).optional(),
});

const variationSchema = z.object({
  variationId: z.string().min(1),
  label: z.string().min(1).max(60),
  pricePaise: z.number().int().min(100),
  mrpPaise: z.number().int().min(100).optional(),
  stockQuantity: z.number().int().min(0).default(25),
  isAvailable: z.boolean().default(true),
});

const createProductSchema = z.object({
  merchantId: z.string().optional(),
  categoryId: z.string().optional(),
  categoryName: z.string().min(2).max(80),
  name: z.string().min(2).max(140),
  description: z.string().max(800).default(''),
  imageUrl: z.string().default(''),
  unitLabel: z.string().min(1).max(40).default('1 unit'),
  pricePaise: z.number().int().min(100),
  mrpPaise: z.number().int().min(100).optional(),
  gstRateBps: z.number().int().min(0).max(2800).default(0),
  stockQuantity: z.number().int().min(0).default(50),
  isAvailable: z.boolean().default(true),
  isDailyEssential: z.boolean().default(false),
  isFeaturedOffer: z.boolean().default(false),
  variations: z.array(variationSchema).default([]),
  tags: z.array(z.string()).default([]),
});

const updateProductSchema = createProductSchema.partial();

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
}

productsRouter.get(
  '/',
  validate({ query: listProductsQuery }),
  asyncHandler(async (req, res) => {
    const query = req.query as z.infer<typeof listProductsQuery>;
    const filter: Record<string, unknown> = {};

    if (query.merchantId && Types.ObjectId.isValid(query.merchantId)) {
      filter.merchantId = new Types.ObjectId(query.merchantId);
    }
    if (query.includeUnavailable !== 'true') {
      filter.isAvailable = true;
    }
    if (query.categoryName) {
      filter.categoryName = new RegExp(`^${query.categoryName}$`, 'i');
    }
    if (query.dailyEssentials === 'true') {
      filter.isDailyEssential = true;
    }
    if (query.featuredOffers === 'true') {
      filter.isFeaturedOffer = true;
    }
    if (query.search) {
      filter.$or = [
        { name: new RegExp(query.search, 'i') },
        { description: new RegExp(query.search, 'i') },
        { tags: new RegExp(query.search, 'i') },
      ];
    }

    const products = await ProductModel.find(filter)
      .populate('merchantId', 'name categories minPoolThresholdPaise pooledDeliveryFeePaise baseDeliveryFeePaise')
      .sort({ isFeaturedOffer: -1, isDailyEssential: -1, createdAt: -1 })
      .lean();

    res.json({ success: true, data: products });
  }),
);

productsRouter.get(
  '/:productId',
  asyncHandler(async (req, res) => {
    const product = await ProductModel.findById(req.params.productId)
      .populate('merchantId', 'name minPoolThresholdPaise baseDeliveryFeePaise pooledDeliveryFeePaise estimatedPrepMinutes')
      .lean();
    if (!product) {
      throw new NotFoundError('Product not found');
    }
    res.json({ success: true, data: product });
  }),
);

productsRouter.post(
  '/',
  authenticate,
  requireRole(UserRole.MERCHANT, UserRole.ADMIN),
  validate({ body: createProductSchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createProductSchema>;
    const merchant = body.merchantId
      ? await MerchantModel.findById(body.merchantId)
      : await MerchantModel.findOne({ ownerUserId: req.user!.userId });

    if (!merchant) {
      throw new NotFoundError('Merchant shop not found');
    }

    if (
      req.user!.role !== UserRole.ADMIN &&
      merchant.ownerUserId.toString() !== req.user!.userId
    ) {
      throw new ForbiddenError('Cannot add products to another merchant');
    }

    const slug = `${slugify(body.name)}-${crypto.randomBytes(2).toString('hex')}`;
    const product = await ProductModel.create({
      ...body,
      merchantId: merchant._id,
      categoryId: body.categoryId ? new Types.ObjectId(body.categoryId) : undefined,
      slug,
    });

    res.status(201).json({ success: true, data: product });
  }),
);

productsRouter.patch(
  '/:productId',
  authenticate,
  requireRole(UserRole.MERCHANT, UserRole.ADMIN),
  validate({ body: updateProductSchema }),
  asyncHandler(async (req, res) => {
    const product = await ProductModel.findById(req.params.productId);
    if (!product) {
      throw new NotFoundError('Product not found');
    }

    const merchant = await MerchantModel.findById(product.merchantId);
    if (!merchant) {
      throw new NotFoundError('Merchant not found');
    }

    if (
      req.user!.role !== UserRole.ADMIN &&
      merchant.ownerUserId.toString() !== req.user!.userId
    ) {
      throw new ForbiddenError('Cannot update products for another merchant');
    }

    Object.assign(product, req.body);
    await product.save();

    res.json({ success: true, data: product });
  }),
);

productsRouter.delete(
  '/:productId',
  authenticate,
  requireRole(UserRole.MERCHANT, UserRole.ADMIN),
  asyncHandler(async (req, res) => {
    const product = await ProductModel.findById(req.params.productId);
    if (!product) {
      throw new NotFoundError('Product not found');
    }

    const merchant = await MerchantModel.findById(product.merchantId);
    if (
      req.user!.role !== UserRole.ADMIN &&
      merchant?.ownerUserId.toString() !== req.user!.userId
    ) {
      throw new ForbiddenError('Cannot delete products for another merchant');
    }

    await product.deleteOne();
    res.json({ success: true, data: { deleted: true } });
  }),
);
