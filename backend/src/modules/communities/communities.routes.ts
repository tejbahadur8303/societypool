import crypto from 'node:crypto';
import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { CommunityModel } from '../../models/community.model.js';
import { MembershipModel } from '../../models/membership.model.js';
import { UserModel } from '../../models/user.model.js';
import { recordAuditLog } from '../../services/audit.service.js';
import { CommunityType, MembershipStatus, VerificationStatus } from '../../types/enums.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';

export const communitiesRouter = Router();

const listCommunitiesQuery = z.object({
  search: z.string().optional(),
  city: z.string().optional(),
  type: z.nativeEnum(CommunityType).optional(),
  pincode: z.string().optional(),
});

const createCommunitySchema = z.object({
  name: z.string().min(3).max(140),
  type: z.nativeEnum(CommunityType),
  addressLine: z.string().min(5).max(200),
  landmark: z.string().max(120).optional(),
  city: z.string().min(2).max(80),
  state: z.string().min(2).max(80),
  pincode: z.string().regex(/^\d{6}$/),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  requiresGateVerification: z.boolean().default(false),
});

const joinCommunitySchema = z.object({
  unitNumber: z.string().min(1).max(40),
  blockOrWing: z.string().max(40).optional(),
  residentType: z.string().max(40).default('RESIDENT'),
  verificationNote: z.string().max(250).optional(),
});

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
}

communitiesRouter.get(
  '/',
  validate({ query: listCommunitiesQuery }),
  asyncHandler(async (req, res) => {
    const { search, city, type, pincode } = req.query as z.infer<typeof listCommunitiesQuery>;
    const filter: Record<string, unknown> = {
      isActive: true,
      verificationStatus: VerificationStatus.VERIFIED,
    };

    if (city) filter.city = new RegExp(city, 'i');
    if (type) filter.type = type;
    if (pincode) filter.pincode = pincode;
    if (search) {
      filter.$or = [
        { name: new RegExp(search, 'i') },
        { code: new RegExp(search, 'i') },
        { addressLine: new RegExp(search, 'i') },
      ];
    }

    const communities = await CommunityModel.find(filter).sort({ memberCount: -1, name: 1 }).lean();
    res.json({ success: true, data: communities });
  }),
);

communitiesRouter.get(
  '/my/memberships',
  authenticate,
  asyncHandler(async (req, res) => {
    const memberships = await MembershipModel.find({ userId: req.user!.userId })
      .populate('communityId')
      .sort({ createdAt: -1 })
      .lean();
    res.json({ success: true, data: memberships });
  }),
);

communitiesRouter.get(
  '/:communityId',
  asyncHandler(async (req, res) => {
    const community = await CommunityModel.findById(req.params.communityId).lean();
    if (!community) {
      throw new NotFoundError('Community not found');
    }
    res.json({ success: true, data: community });
  }),
);

communitiesRouter.post(
  '/',
  authenticate,
  validate({ body: createCommunitySchema }),
  asyncHandler(async (req, res) => {
    const data = req.body as z.infer<typeof createCommunitySchema>;
    const code = `CM-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const slug = `${slugify(data.name)}-${crypto.randomBytes(2).toString('hex')}`;

    const community = await CommunityModel.create({
      name: data.name,
      slug,
      type: data.type,
      code,
      addressLine: data.addressLine,
      landmark: data.landmark,
      city: data.city,
      state: data.state,
      pincode: data.pincode,
      location: {
        type: 'Point',
        coordinates: [data.longitude, data.latitude],
      },
      requiresGateVerification: data.requiresGateVerification,
      verificationStatus: VerificationStatus.PENDING,
      isActive: true,
    });

    await recordAuditLog({
      actorUserId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'COMMUNITY_REQUESTED',
      entityType: 'Community',
      entityId: community._id.toString(),
    });

    res.status(201).json({ success: true, data: community });
  }),
);

communitiesRouter.post(
  '/:communityId/join',
  authenticate,
  validate({ body: joinCommunitySchema }),
  asyncHandler(async (req, res) => {
    const community = await CommunityModel.findById(req.params.communityId);
    if (!community || !community.isActive) {
      throw new NotFoundError('Community not found');
    }

    if (community.verificationStatus !== VerificationStatus.VERIFIED) {
      throw new BadRequestError('This community is pending admin verification');
    }

    const existing = await MembershipModel.findOne({
      userId: req.user!.userId,
      communityId: community._id,
    });

    if (existing) {
      if (existing.status === MembershipStatus.APPROVED) {
        await UserModel.findByIdAndUpdate(req.user!.userId, {
          $set: { activeCommunityId: community._id },
        });
        res.json({ success: true, data: existing });
        return;
      }
      throw new ConflictError('Membership request already exists for this community');
    }

    // Communities that do not require manual gate verification approve automatically upon joining
    const autoApprove = !community.requiresGateVerification;
    const status = autoApprove ? MembershipStatus.APPROVED : MembershipStatus.PENDING;

    const membership = await MembershipModel.create({
      userId: new Types.ObjectId(req.user!.userId),
      communityId: community._id,
      unitNumber: req.body.unitNumber,
      blockOrWing: req.body.blockOrWing,
      residentType: req.body.residentType,
      verificationNote: req.body.verificationNote,
      status,
      ...(autoApprove ? { verifiedAt: new Date() } : {}),
    });

    if (autoApprove) {
      await Promise.all([
        CommunityModel.findByIdAndUpdate(community._id, { $inc: { memberCount: 1 } }),
        UserModel.findByIdAndUpdate(req.user!.userId, {
          $set: { activeCommunityId: community._id },
        }),
      ]);
    }

    res.status(201).json({ success: true, data: membership });
  }),
);

communitiesRouter.post(
  '/:communityId/activate',
  authenticate,
  asyncHandler(async (req, res) => {
    const membership = await MembershipModel.findOne({
      userId: req.user!.userId,
      communityId: req.params.communityId,
      status: MembershipStatus.APPROVED,
    });

    if (!membership) {
      throw new BadRequestError('Approved community membership is required before activating');
    }

    await UserModel.findByIdAndUpdate(req.user!.userId, {
      $set: { activeCommunityId: new Types.ObjectId(req.params.communityId) },
    });

    res.json({ success: true, data: { activeCommunityId: req.params.communityId } });
  }),
);
