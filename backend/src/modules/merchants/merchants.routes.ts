import crypto from 'node:crypto';
import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { MerchantModel } from '../../models/merchant.model.js';
import { ProductModel } from '../../models/product.model.js';
import { ReviewModel } from '../../models/review.model.js';
import { recordAuditLog } from '../../services/audit.service.js';
import { MerchantCategory, UserRole, VerificationStatus } from '../../types/enums.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';

export const merchantsRouter = Router();

const listMerchantsQuery = z.object({
  communityId: z.string().optional(),
  category: z.nativeEnum(MerchantCategory).optional(),
  search: z.string().optional(),
  includeUnverified: z.enum(['true', 'false']).optional(),
});

const registerMerchantSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(500).default(''),
  categories: z.array(z.nativeEnum(MerchantCategory)).min(1),
  phone: z.string().regex(/^\+?[1-9]\d{9,14}$/),
  email: z.string().email().optional(),
  addressLine: z.string().min(5).max(200),
  city: z.string().min(2).max(80),
  pincode: z.string().regex(/^\d{6}$/),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  serviceRadiusMeters: z.number().int().min(200).max(25000).default(3000),
  servedCommunityIds: z.array(z.string()).default([]),
  minPoolThresholdPaise: z.number().int().min(5000).default(20000),
  baseDeliveryFeePaise: z.number().int().min(0).default(3000),
  pooledDeliveryFeePaise: z.number().int().min(0).default(0),
  maxPoolParticipants: z.number().int().min(2).max(100).default(20),
  defaultPoolWindowMinutes: z.number().int().min(5).max(180).default(30),
  estimatedPrepMinutes: z.number().int().min(5).max(120).default(20),
  gstNumber: z.string().max(30).optional(),
  fssaiLicense: z.string().max(30).optional(),
  operatingHours: z
    .object({
      openTime: z.string().default('07:00'),
      closeTime: z.string().default('22:30'),
      isOpenNow: z.boolean().default(true),
    })
    .optional(),
});

const updateMerchantSchema = registerMerchantSchema.partial().extend({
  isDeliveryAvailable: z.boolean().optional(),
  deliveryCapacityPerWindow: z.number().int().min(1).max(200).optional(),
  maxConcurrentPools: z.number().int().min(1).max(100).optional(),
});

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
}

merchantsRouter.get(
  '/',
  validate({ query: listMerchantsQuery }),
  asyncHandler(async (req, res) => {
    const { communityId, category, search } = req.query as z.infer<typeof listMerchantsQuery>;

    const filter: Record<string, unknown> = {
      isActive: true,
      verificationStatus: VerificationStatus.VERIFIED,
    };

    if (communityId && Types.ObjectId.isValid(communityId)) {
      filter.servedCommunityIds = new Types.ObjectId(communityId);
    }
    if (category) {
      filter.categories = category;
    }
    if (search) {
      filter.$or = [
        { name: new RegExp(search, 'i') },
        { description: new RegExp(search, 'i') },
      ];
    }

    const merchants = await MerchantModel.find(filter)
      .sort({ ratingAvg: -1, name: 1 })
      .lean();

    res.json({ success: true, data: merchants });
  }),
);

merchantsRouter.get(
  '/mine',
  authenticate,
  requireRole(UserRole.MERCHANT, UserRole.ADMIN),
  asyncHandler(async (req, res) => {
    const merchant = await MerchantModel.findOne({ ownerUserId: req.user!.userId })
      .populate('servedCommunityIds', 'name type city pincode')
      .lean();

    if (!merchant) {
      throw new NotFoundError('Merchant profile not registered yet');
    }

    res.json({ success: true, data: merchant });
  }),
);

merchantsRouter.get(
  '/:merchantId',
  asyncHandler(async (req, res) => {
    const merchant = await MerchantModel.findById(req.params.merchantId)
      .populate('servedCommunityIds', 'name type city pincode')
      .lean();

    if (!merchant) {
      throw new NotFoundError('Merchant not found');
    }

    const [productsCount, reviews] = await Promise.all([
      ProductModel.countDocuments({ merchantId: merchant._id, isAvailable: true }),
      ReviewModel.find({ merchantId: merchant._id })
        .populate('customerId', 'fullName avatarUrl')
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
    ]);

    res.json({
      success: true,
      data: {
        ...merchant,
        productsCount,
        reviews,
      },
    });
  }),
);

merchantsRouter.post(
  '/',
  authenticate,
  requireRole(UserRole.MERCHANT, UserRole.ADMIN),
  validate({ body: registerMerchantSchema }),
  asyncHandler(async (req, res) => {
    const existing = await MerchantModel.findOne({ ownerUserId: req.user!.userId });
    if (existing && req.user!.role !== UserRole.ADMIN) {
      throw new ConflictError('You already have a registered merchant shop');
    }

    const body = req.body as z.infer<typeof registerMerchantSchema>;
    const slug = `${slugify(body.name)}-${crypto.randomBytes(2).toString('hex')}`;

    const merchant = await MerchantModel.create({
      ownerUserId: new Types.ObjectId(req.user!.userId),
      name: body.name,
      slug,
      description: body.description,
      categories: body.categories,
      phone: body.phone,
      email: body.email,
      addressLine: body.addressLine,
      city: body.city,
      pincode: body.pincode,
      location: {
        type: 'Point',
        coordinates: [body.longitude, body.latitude],
      },
      serviceRadiusMeters: body.serviceRadiusMeters,
      servedCommunityIds: body.servedCommunityIds.map((id) => new Types.ObjectId(id)),
      operatingHours: body.operatingHours ?? {
        openTime: '07:00',
        closeTime: '22:30',
        isOpenNow: true,
      },
      minPoolThresholdPaise: body.minPoolThresholdPaise,
      baseDeliveryFeePaise: body.baseDeliveryFeePaise,
      pooledDeliveryFeePaise: body.pooledDeliveryFeePaise,
      maxPoolParticipants: body.maxPoolParticipants,
      defaultPoolWindowMinutes: body.defaultPoolWindowMinutes,
      estimatedPrepMinutes: body.estimatedPrepMinutes,
      gstNumber: body.gstNumber,
      fssaiLicense: body.fssaiLicense,
      verificationStatus:
        req.user!.role === UserRole.ADMIN
          ? VerificationStatus.VERIFIED
          : VerificationStatus.PENDING,
    });

    await recordAuditLog({
      actorUserId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'MERCHANT_REGISTERED',
      entityType: 'Merchant',
      entityId: merchant._id.toString(),
    });

    res.status(201).json({ success: true, data: merchant });
  }),
);

merchantsRouter.patch(
  '/:merchantId',
  authenticate,
  requireRole(UserRole.MERCHANT, UserRole.ADMIN),
  validate({ body: updateMerchantSchema }),
  asyncHandler(async (req, res) => {
    const merchant = await MerchantModel.findById(req.params.merchantId);
    if (!merchant) {
      throw new NotFoundError('Merchant not found');
    }

    if (
      req.user!.role !== UserRole.ADMIN &&
      merchant.ownerUserId.toString() !== req.user!.userId
    ) {
      throw new ForbiddenError('You do not own this merchant shop');
    }

    const body = req.body as z.infer<typeof updateMerchantSchema>;
    if (body.latitude !== undefined && body.longitude !== undefined) {
      merchant.location = {
        type: 'Point',
        coordinates: [body.longitude, body.latitude],
      };
    }

    if (body.servedCommunityIds) {
      merchant.servedCommunityIds = body.servedCommunityIds.map((id) => new Types.ObjectId(id));
    }

    const { latitude: _lat, longitude: _lng, servedCommunityIds: _sc, ...rest } = body;
    Object.assign(merchant, rest);
    await merchant.save();

    res.json({ success: true, data: merchant });
  }),
);
