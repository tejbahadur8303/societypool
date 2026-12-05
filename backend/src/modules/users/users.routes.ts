import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { UserModel } from '../../models/user.model.js';
import { UserSegment } from '../../types/enums.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { NotFoundError } from '../../utils/errors.js';

export const usersRouter = Router();

usersRouter.use(authenticate);

const updateProfileSchema = z.object({
  fullName: z.string().min(2).max(100).optional(),
  email: z.string().email().optional(),
  avatarUrl: z.string().url().optional(),
  segment: z.nativeEnum(UserSegment).optional(),
});

const fcmTokenSchema = z.object({
  token: z.string().min(10).max(512),
});

usersRouter.patch(
  '/me',
  validate({ body: updateProfileSchema }),
  asyncHandler(async (req, res) => {
    const user = await UserModel.findByIdAndUpdate(
      req.user!.userId,
      { $set: req.body },
      { new: true, runValidators: true },
    ).lean();

    if (!user) {
      throw new NotFoundError('User not found');
    }

    res.json({
      success: true,
      data: {
        id: user._id.toString(),
        phone: user.phone,
        email: user.email,
        fullName: user.fullName,
        avatarUrl: user.avatarUrl,
        role: user.role,
        segment: user.segment,
        activeCommunityId: user.activeCommunityId?.toString(),
        defaultAddressId: user.defaultAddressId?.toString(),
        rewardPoints: user.rewardPoints,
        rewardCreditPaise: user.rewardCreditPaise,
      },
    });
  }),
);

usersRouter.post(
  '/me/fcm-token',
  validate({ body: fcmTokenSchema }),
  asyncHandler(async (req, res) => {
    await UserModel.findByIdAndUpdate(req.user!.userId, {
      $addToSet: { fcmTokens: req.body.token },
    });
    res.json({ success: true, data: { registered: true } });
  }),
);
