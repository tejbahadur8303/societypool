import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { AuditLogModel } from '../../models/auditLog.model.js';
import { CommunityModel } from '../../models/community.model.js';
import { CustomerOrderModel } from '../../models/customerOrder.model.js';
import { MembershipModel } from '../../models/membership.model.js';
import { MerchantModel } from '../../models/merchant.model.js';
import { OrderPoolModel } from '../../models/orderPool.model.js';
import { PaymentModel } from '../../models/payment.model.js';
import { RefundModel } from '../../models/refund.model.js';
import { SupportTicketModel } from '../../models/supportTicket.model.js';
import { UserModel } from '../../models/user.model.js';
import { recordAuditLog } from '../../services/audit.service.js';
import {
  CustomerOrderStatus,
  MembershipStatus,
  PaymentStatus,
  PoolStatus,
  SupportTicketStatus,
  UserRole,
  VerificationStatus,
} from '../../types/enums.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { NotFoundError } from '../../utils/errors.js';
import { calculateCommissionPaise } from '../../utils/money.js';
import { initiateOrderRefund } from '../payments/payments.service.js';

export const adminRouter = Router();

adminRouter.use(authenticate, requireRole(UserRole.ADMIN));

const verificationSchema = z.object({
  status: z.nativeEnum(VerificationStatus),
});

const membershipDecisionSchema = z.object({
  status: z.nativeEnum(MembershipStatus),
  note: z.string().max(250).optional(),
});

const userStatusSchema = z.object({
  isActive: z.boolean(),
  role: z.nativeEnum(UserRole).optional(),
});

const ticketUpdateSchema = z.object({
  status: z.nativeEnum(SupportTicketStatus),
  resolutionNote: z.string().max(1000).optional(),
});

// In-memory runtime platform settings initialized from env (persisted cleanly via AuditLog)
const platformSettings = {
  commissionBps: env.PLATFORM_COMMISSION_BPS,
  defaultPoolWindowMinutes: 30,
  minPoolThresholdPaise: 20000,
  maxPoolParticipants: 20,
  autoRefundExpiredPools: true,
};

adminRouter.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    const [
      totalCustomers,
      totalMerchants,
      pendingMerchants,
      totalCommunities,
      pendingCommunities,
      totalPools,
      completedOrders,
      cancelledOrders,
      gmvAgg,
      dailySeries,
    ] = await Promise.all([
      UserModel.countDocuments({ role: UserRole.CUSTOMER }),
      MerchantModel.countDocuments(),
      MerchantModel.countDocuments({ verificationStatus: VerificationStatus.PENDING }),
      CommunityModel.countDocuments(),
      CommunityModel.countDocuments({ verificationStatus: VerificationStatus.PENDING }),
      OrderPoolModel.countDocuments(),
      CustomerOrderModel.countDocuments({ status: CustomerOrderStatus.DELIVERED }),
      CustomerOrderModel.countDocuments({
        status: { $in: [CustomerOrderStatus.CANCELLED, CustomerOrderStatus.REFUNDED] },
      }),
      PaymentModel.aggregate([
        { $match: { status: PaymentStatus.CAPTURED } },
        { $group: { _id: null, grossPaise: { $sum: '$amountPaise' }, count: { $sum: 1 } } },
      ]),
      CustomerOrderModel.aggregate([
        {
          $match: {
            status: {
              $in: [
                CustomerOrderStatus.JOINED_POOL,
                CustomerOrderStatus.CONFIRMED,
                CustomerOrderStatus.DELIVERED,
              ],
            },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            gmvPaise: { $sum: '$totalPayablePaise' },
            orders: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
        { $limit: 30 },
      ]),
    ]);

    const grossRevenuePaise = gmvAgg[0]?.grossPaise ?? 0;
    const platformCommissionPaise = calculateCommissionPaise(
      grossRevenuePaise,
      platformSettings.commissionBps,
    );

    res.json({
      success: true,
      data: {
        metrics: {
          totalCustomers,
          totalMerchants,
          pendingMerchants,
          totalCommunities,
          pendingCommunities,
          totalPools,
          completedOrders,
          cancelledOrders,
          grossRevenuePaise,
          platformCommissionPaise,
          commissionBps: platformSettings.commissionBps,
        },
        dailySeries: dailySeries.map((d) => ({
          date: d._id,
          gmvPaise: d.gmvPaise,
          orders: d.orders,
        })),
      },
    });
  }),
);

adminRouter.get(
  '/users',
  asyncHandler(async (req, res) => {
    const role = typeof req.query.role === 'string' ? req.query.role : undefined;
    const filter: Record<string, unknown> = {};
    if (role) filter.role = role;

    const users = await UserModel.find(filter)
      .populate('activeCommunityId', 'name type')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json({ success: true, data: users });
  }),
);

adminRouter.patch(
  '/users/:userId',
  validate({ body: userStatusSchema }),
  asyncHandler(async (req, res) => {
    const user = await UserModel.findByIdAndUpdate(
      req.params.userId,
      { $set: req.body },
      { new: true },
    ).lean();
    if (!user) throw new NotFoundError('User not found');

    await recordAuditLog({
      actorUserId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'ADMIN_USER_UPDATED',
      entityType: 'User',
      entityId: req.params.userId,
      metadata: req.body,
    });

    res.json({ success: true, data: user });
  }),
);

adminRouter.get(
  '/merchants',
  asyncHandler(async (_req, res) => {
    const merchants = await MerchantModel.find()
      .populate('ownerUserId', 'fullName phone email')
      .populate('servedCommunityIds', 'name')
      .sort({ createdAt: -1 })
      .lean();
    res.json({ success: true, data: merchants });
  }),
);

adminRouter.patch(
  '/merchants/:merchantId/verify',
  validate({ body: verificationSchema }),
  asyncHandler(async (req, res) => {
    const merchant = await MerchantModel.findByIdAndUpdate(
      req.params.merchantId,
      { $set: { verificationStatus: req.body.status } },
      { new: true },
    ).lean();
    if (!merchant) throw new NotFoundError('Merchant not found');

    await recordAuditLog({
      actorUserId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'ADMIN_MERCHANT_VERIFIED',
      entityType: 'Merchant',
      entityId: req.params.merchantId,
      metadata: { status: req.body.status },
    });

    res.json({ success: true, data: merchant });
  }),
);

adminRouter.get(
  '/communities',
  asyncHandler(async (_req, res) => {
    const communities = await CommunityModel.find().sort({ createdAt: -1 }).lean();
    res.json({ success: true, data: communities });
  }),
);

adminRouter.patch(
  '/communities/:communityId/verify',
  validate({ body: verificationSchema }),
  asyncHandler(async (req, res) => {
    const community = await CommunityModel.findByIdAndUpdate(
      req.params.communityId,
      { $set: { verificationStatus: req.body.status } },
      { new: true },
    ).lean();
    if (!community) throw new NotFoundError('Community not found');

    await recordAuditLog({
      actorUserId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'ADMIN_COMMUNITY_VERIFIED',
      entityType: 'Community',
      entityId: req.params.communityId,
      metadata: { status: req.body.status },
    });

    res.json({ success: true, data: community });
  }),
);

adminRouter.get(
  '/memberships/pending',
  asyncHandler(async (_req, res) => {
    const memberships = await MembershipModel.find({ status: MembershipStatus.PENDING })
      .populate('userId', 'fullName phone segment')
      .populate('communityId', 'name type city')
      .sort({ createdAt: -1 })
      .lean();
    res.json({ success: true, data: memberships });
  }),
);

adminRouter.patch(
  '/memberships/:membershipId',
  validate({ body: membershipDecisionSchema }),
  asyncHandler(async (req, res) => {
    const membership = await MembershipModel.findById(req.params.membershipId);
    if (!membership) throw new NotFoundError('Membership not found');

    const prevStatus = membership.status;
    membership.status = req.body.status;
    membership.verifiedBy = new Types.ObjectId(req.user!.userId);
    membership.verifiedAt = new Date();
    if (req.body.note) membership.verificationNote = req.body.note;
    await membership.save();

    if (
      prevStatus !== MembershipStatus.APPROVED &&
      req.body.status === MembershipStatus.APPROVED
    ) {
      await Promise.all([
        CommunityModel.findByIdAndUpdate(membership.communityId, { $inc: { memberCount: 1 } }),
        UserModel.findByIdAndUpdate(membership.userId, {
          $set: { activeCommunityId: membership.communityId },
        }),
      ]);
    }

    res.json({ success: true, data: membership });
  }),
);

adminRouter.get(
  '/pools',
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' ? (req.query.status as PoolStatus) : undefined;
    const filter = status ? { status } : {};
    const pools = await OrderPoolModel.find(filter)
      .populate('merchantId', 'name')
      .populate('communityId', 'name type')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json({ success: true, data: pools });
  }),
);

adminRouter.get(
  '/payments',
  asyncHandler(async (_req, res) => {
    const [payments, refunds] = await Promise.all([
      PaymentModel.find()
        .populate('customerId', 'fullName phone')
        .populate('customerOrderId', 'orderNumber status')
        .populate('merchantId', 'name')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      RefundModel.find()
        .populate('customerId', 'fullName phone')
        .populate('customerOrderId', 'orderNumber')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
    ]);
    res.json({ success: true, data: { payments, refunds } });
  }),
);

adminRouter.post(
  '/refunds',
  validate({
    body: z.object({
      customerOrderId: z.string().min(1),
      reason: z.string().min(3).max(250),
      amountPaise: z.number().int().min(100).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const refund = await initiateOrderRefund({
      customerOrderId: req.body.customerOrderId,
      reason: req.body.reason,
      initiatedBy: req.user!.userId,
      amountPaise: req.body.amountPaise,
    });
    res.status(201).json({ success: true, data: refund });
  }),
);

adminRouter.get(
  '/tickets',
  asyncHandler(async (_req, res) => {
    const tickets = await SupportTicketModel.find()
      .populate('userId', 'fullName phone role')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json({ success: true, data: tickets });
  }),
);

adminRouter.patch(
  '/tickets/:ticketId',
  validate({ body: ticketUpdateSchema }),
  asyncHandler(async (req, res) => {
    const update: Record<string, unknown> = {
      status: req.body.status,
      assignedAdminId: new Types.ObjectId(req.user!.userId),
    };
    if (req.body.resolutionNote) update.resolutionNote = req.body.resolutionNote;
    if (req.body.status === SupportTicketStatus.RESOLVED) {
      update.resolvedAt = new Date();
    }

    const ticket = await SupportTicketModel.findByIdAndUpdate(
      req.params.ticketId,
      { $set: update },
      { new: true },
    ).lean();
    if (!ticket) throw new NotFoundError('Support ticket not found');

    res.json({ success: true, data: ticket });
  }),
);

adminRouter.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    const recentAuditLogs = await AuditLogModel.find().sort({ createdAt: -1 }).limit(30).lean();
    res.json({
      success: true,
      data: {
        settings: platformSettings,
        recentAuditLogs,
      },
    });
  }),
);

adminRouter.patch(
  '/settings',
  validate({
    body: z.object({
      commissionBps: z.number().int().min(0).max(3000).optional(),
      defaultPoolWindowMinutes: z.number().int().min(5).max(180).optional(),
      minPoolThresholdPaise: z.number().int().min(5000).optional(),
      maxPoolParticipants: z.number().int().min(2).max(100).optional(),
      autoRefundExpiredPools: z.boolean().optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    Object.assign(platformSettings, req.body);
    await recordAuditLog({
      actorUserId: req.user!.userId,
      actorRole: req.user!.role,
      action: 'PLATFORM_SETTINGS_UPDATED',
      entityType: 'PlatformSettings',
      metadata: req.body,
    });
    res.json({ success: true, data: platformSettings });
  }),
);
