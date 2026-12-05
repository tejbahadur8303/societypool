import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { authRateLimiter } from '../../middleware/rateLimit.js';
import { validate } from '../../middleware/validate.js';
import { AddressModel } from '../../models/address.model.js';
import { CommunityModel } from '../../models/community.model.js';
import { MembershipModel } from '../../models/membership.model.js';
import { MerchantModel } from '../../models/merchant.model.js';
import { UserModel } from '../../models/user.model.js';
import { UserRole, UserSegment } from '../../types/enums.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  loginWithPassword,
  logoutUser,
  refreshAuthTokens,
  registerWithPassword,
  requestOtp,
  verifyOtpAndAuthenticate,
} from './auth.service.js';

export const authRouter = Router();

const phoneRegex = /^\+?[1-9]\d{9,14}$/;

const otpRequestSchema = z.object({
  phone: z.string().regex(phoneRegex, 'Enter a valid phone number with country code'),
  purpose: z.enum(['LOGIN', 'REGISTER']).default('LOGIN'),
});

const otpVerifySchema = z.object({
  phone: z.string().regex(phoneRegex),
  otp: z.string().regex(/^\d{6}$/, 'OTP must be 6 digits'),
  fullName: z.string().min(2).max(100).optional(),
  segment: z.nativeEnum(UserSegment).optional(),
});

const registerSchema = z.object({
  phone: z.string().regex(phoneRegex),
  email: z.string().email().optional(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  fullName: z.string().min(2).max(100),
  role: z.enum([UserRole.CUSTOMER, UserRole.MERCHANT, UserRole.DELIVERY_PARTNER]).optional(),
  segment: z.nativeEnum(UserSegment).optional(),
});

const loginSchema = z.object({
  identifier: z.string().min(3),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

authRouter.post(
  '/otp/request',
  authRateLimiter,
  validate({ body: otpRequestSchema }),
  asyncHandler(async (req, res) => {
    const result = await requestOtp(req.body.phone, req.body.purpose);
    res.json({ success: true, data: result });
  }),
);

authRouter.post(
  '/otp/verify',
  authRateLimiter,
  validate({ body: otpVerifySchema }),
  asyncHandler(async (req, res) => {
    const result = await verifyOtpAndAuthenticate({
      ...req.body,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: result });
  }),
);

authRouter.post(
  '/register',
  authRateLimiter,
  validate({ body: registerSchema }),
  asyncHandler(async (req, res) => {
    const result = await registerWithPassword({
      ...req.body,
      ipAddress: req.ip,
    });
    res.status(201).json({ success: true, data: result });
  }),
);

authRouter.post(
  '/login',
  authRateLimiter,
  validate({ body: loginSchema }),
  asyncHandler(async (req, res) => {
    const result = await loginWithPassword({
      ...req.body,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: result });
  }),
);

authRouter.post(
  '/refresh',
  validate({ body: refreshSchema }),
  asyncHandler(async (req, res) => {
    const result = await refreshAuthTokens(req.body.refreshToken);
    res.json({ success: true, data: result });
  }),
);

authRouter.post(
  '/logout',
  authenticate,
  asyncHandler(async (req, res) => {
    await logoutUser(req.user!.userId);
    res.json({ success: true, data: { loggedOut: true } });
  }),
);

authRouter.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const user = await UserModel.findById(req.user!.userId).lean();
    const [memberships, addresses, activeCommunity, merchantProfile] = await Promise.all([
      MembershipModel.find({ userId: req.user!.userId })
        .populate('communityId', 'name type code city pincode verificationStatus')
        .lean(),
      AddressModel.find({ userId: req.user!.userId }).sort({ isDefault: -1, createdAt: -1 }).lean(),
      user?.activeCommunityId ? CommunityModel.findById(user.activeCommunityId).lean() : null,
      req.user!.role === UserRole.MERCHANT
        ? MerchantModel.findOne({ ownerUserId: req.user!.userId }).lean()
        : null,
    ]);

    res.json({
      success: true,
      data: {
        user: user
          ? {
              id: user._id.toString(),
              phone: user.phone,
              email: user.email,
              fullName: user.fullName,
              avatarUrl: user.avatarUrl,
              role: user.role,
              segment: user.segment,
              activeCommunityId: user.activeCommunityId?.toString(),
              defaultAddressId: user.defaultAddressId?.toString(),
              isPhoneVerified: user.isPhoneVerified,
              rewardPoints: user.rewardPoints,
              rewardCreditPaise: user.rewardCreditPaise,
            }
          : null,
        activeCommunity,
        memberships,
        addresses,
        merchantProfile,
      },
    });
  }),
);
