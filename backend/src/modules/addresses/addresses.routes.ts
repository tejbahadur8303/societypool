import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { AddressModel } from '../../models/address.model.js';
import { UserModel } from '../../models/user.model.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { NotFoundError } from '../../utils/errors.js';

export const addressesRouter = Router();

addressesRouter.use(authenticate);

const addressBodySchema = z.object({
  communityId: z.string().optional(),
  label: z.string().min(2).max(40),
  recipientName: z.string().min(2).max(100),
  phone: z.string().regex(/^\+?[1-9]\d{9,14}$/),
  flatOrRoom: z.string().min(1).max(60),
  buildingOrBlock: z.string().max(60).optional(),
  streetLine: z.string().min(3).max(200),
  landmark: z.string().max(120).optional(),
  city: z.string().min(2).max(80),
  pincode: z.string().regex(/^\d{6}$/, 'Pincode must be 6 digits'),
  deliveryInstructions: z.string().max(250).optional(),
  isDefault: z.boolean().optional(),
});

addressesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const addresses = await AddressModel.find({ userId: req.user!.userId })
      .sort({ isDefault: -1, createdAt: -1 })
      .lean();
    res.json({ success: true, data: addresses });
  }),
);

addressesRouter.post(
  '/',
  validate({ body: addressBodySchema }),
  asyncHandler(async (req, res) => {
    const existingCount = await AddressModel.countDocuments({ userId: req.user!.userId });
    const isDefault = req.body.isDefault ?? existingCount === 0;

    if (isDefault) {
      await AddressModel.updateMany({ userId: req.user!.userId }, { $set: { isDefault: false } });
    }

    const address = await AddressModel.create({
      ...req.body,
      userId: new Types.ObjectId(req.user!.userId),
      communityId: req.body.communityId ? new Types.ObjectId(req.body.communityId) : undefined,
      isDefault,
    });

    if (isDefault) {
      await UserModel.findByIdAndUpdate(req.user!.userId, {
        $set: { defaultAddressId: address._id },
      });
    }

    res.status(201).json({ success: true, data: address });
  }),
);

addressesRouter.patch(
  '/:addressId',
  validate({ body: addressBodySchema.partial() }),
  asyncHandler(async (req, res) => {
    const { addressId } = req.params;
    const address = await AddressModel.findOne({
      _id: addressId,
      userId: req.user!.userId,
    });
    if (!address) {
      throw new NotFoundError('Address not found');
    }

    if (req.body.isDefault === true) {
      await AddressModel.updateMany({ userId: req.user!.userId }, { $set: { isDefault: false } });
    }

    Object.assign(address, req.body);
    await address.save();

    if (address.isDefault) {
      await UserModel.findByIdAndUpdate(req.user!.userId, {
        $set: { defaultAddressId: address._id },
      });
    }

    res.json({ success: true, data: address });
  }),
);

addressesRouter.delete(
  '/:addressId',
  asyncHandler(async (req, res) => {
    const deleted = await AddressModel.findOneAndDelete({
      _id: req.params.addressId,
      userId: req.user!.userId,
    });
    if (!deleted) {
      throw new NotFoundError('Address not found');
    }
    res.json({ success: true, data: { deleted: true } });
  }),
);
