import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { CategoryModel } from '../../models/category.model.js';
import { MerchantModel } from '../../models/merchant.model.js';
import { UserRole } from '../../types/enums.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ForbiddenError, NotFoundError } from '../../utils/errors.js';

export const categoriesRouter = Router();

const createCategorySchema = z.object({
  merchantId: z.string().optional(),
  name: z.string().min(2).max(80),
  iconName: z.string().default('shopping_bag'),
  imageUrl: z.string().url().optional(),
  sortOrder: z.number().int().default(0),
});

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

categoriesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const merchantId = typeof req.query.merchantId === 'string' ? req.query.merchantId : undefined;
    const filter: Record<string, unknown> = { isActive: true };
    if (merchantId && Types.ObjectId.isValid(merchantId)) {
      filter.$or = [{ merchantId: new Types.ObjectId(merchantId) }, { merchantId: null }];
    } else {
      filter.merchantId = null;
    }

    const categories = await CategoryModel.find(filter).sort({ sortOrder: 1, name: 1 }).lean();
    res.json({ success: true, data: categories });
  }),
);

categoriesRouter.post(
  '/',
  authenticate,
  requireRole(UserRole.MERCHANT, UserRole.ADMIN),
  validate({ body: createCategorySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createCategorySchema>;
    let merchantObjectId: Types.ObjectId | null = null;

    if (body.merchantId) {
      const merchant = await MerchantModel.findById(body.merchantId);
      if (!merchant) throw new NotFoundError('Merchant not found');
      if (
        req.user!.role !== UserRole.ADMIN &&
        merchant.ownerUserId.toString() !== req.user!.userId
      ) {
        throw new ForbiddenError('Not authorized to add categories for this merchant');
      }
      merchantObjectId = merchant._id;
    } else if (req.user!.role === UserRole.MERCHANT) {
      const merchant = await MerchantModel.findOne({ ownerUserId: req.user!.userId });
      if (!merchant) throw new NotFoundError('Merchant shop not found');
      merchantObjectId = merchant._id;
    }

    const category = await CategoryModel.create({
      merchantId: merchantObjectId,
      name: body.name,
      slug: slugify(body.name),
      iconName: body.iconName,
      imageUrl: body.imageUrl,
      sortOrder: body.sortOrder,
    });

    res.status(201).json({ success: true, data: category });
  }),
);
