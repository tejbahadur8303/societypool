import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { CartModel } from '../../models/cart.model.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { addOrUpdateCartItem, buildCartSummary } from './cart.service.js';

export const cartRouter = Router();

cartRouter.use(authenticate);

const addItemSchema = z.object({
  productId: z.string().min(1),
  variationId: z.string().optional(),
  quantity: z.number().int().min(1).max(99),
  communityId: z.string().optional(),
  replaceMerchant: z.boolean().optional(),
});

const removeItemParams = z.object({
  productId: z.string().min(1),
});

cartRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const cart = await CartModel.findOne({ userId: req.user!.userId });
    const targetPoolId = typeof req.query.poolId === 'string' ? req.query.poolId : undefined;
    const summary = await buildCartSummary(cart, targetPoolId);
    res.json({ success: true, data: summary });
  }),
);

cartRouter.post(
  '/items',
  validate({ body: addItemSchema }),
  asyncHandler(async (req, res) => {
    const summary = await addOrUpdateCartItem({
      userId: req.user!.userId,
      communityId: req.body.communityId ?? req.user!.activeCommunityId,
      productId: req.body.productId,
      variationId: req.body.variationId,
      quantity: req.body.quantity,
      replaceMerchant: req.body.replaceMerchant,
    });
    res.json({ success: true, data: summary });
  }),
);

cartRouter.delete(
  '/items/:productId',
  validate({ params: removeItemParams }),
  asyncHandler(async (req, res) => {
    const variationId =
      typeof req.query.variationId === 'string' ? req.query.variationId : undefined;
    const cart = await CartModel.findOne({ userId: req.user!.userId });
    if (cart) {
      cart.items = cart.items.filter(
        (item) =>
          !(
            item.productId.toString() === req.params.productId &&
            (variationId === undefined || item.variationId === variationId)
          ),
      );
      if (cart.items.length === 0) {
        cart.merchantId = undefined;
      }
      await cart.save();
    }
    const summary = await buildCartSummary(cart);
    res.json({ success: true, data: summary });
  }),
);

cartRouter.delete(
  '/',
  asyncHandler(async (req, res) => {
    await CartModel.findOneAndUpdate(
      { userId: req.user!.userId },
      { $set: { items: [] }, $unset: { merchantId: 1 } },
    );
    const summary = await buildCartSummary(null);
    res.json({ success: true, data: summary });
  }),
);
