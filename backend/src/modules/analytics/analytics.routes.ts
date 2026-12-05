import { Router } from 'express';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { CustomerOrderModel } from '../../models/customerOrder.model.js';
import { MerchantModel } from '../../models/merchant.model.js';
import { OrderItemModel } from '../../models/orderItem.model.js';
import { OrderPoolModel } from '../../models/orderPool.model.js';
import { CustomerOrderStatus, PoolStatus, UserRole } from '../../types/enums.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { NotFoundError } from '../../utils/errors.js';

export const analyticsRouter = Router();

analyticsRouter.use(authenticate, requireRole(UserRole.MERCHANT, UserRole.ADMIN));

analyticsRouter.get(
  '/merchant',
  asyncHandler(async (req, res) => {
    const merchantIdParam =
      typeof req.query.merchantId === 'string' ? req.query.merchantId : undefined;

    const merchant =
      req.user!.role === UserRole.ADMIN && merchantIdParam
        ? await MerchantModel.findById(merchantIdParam).lean()
        : await MerchantModel.findOne({ ownerUserId: req.user!.userId }).lean();

    if (!merchant) {
      throw new NotFoundError('Merchant shop not found');
    }

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const paidStatuses = [
      CustomerOrderStatus.JOINED_POOL,
      CustomerOrderStatus.CONFIRMED,
      CustomerOrderStatus.PREPARING,
      CustomerOrderStatus.READY_FOR_PICKUP,
      CustomerOrderStatus.OUT_FOR_DELIVERY,
      CustomerOrderStatus.DELIVERED,
    ];

    const [
      todayAgg,
      allTimeAgg,
      activePoolsCount,
      completedOrdersCount,
      pendingOrdersCount,
      dailyRevenueSeries,
      popularProducts,
      peakHours,
      repeatCustomerStats,
    ] = await Promise.all([
      CustomerOrderModel.aggregate([
        {
          $match: {
            merchantId: merchant._id,
            status: { $in: paidStatuses },
            createdAt: { $gte: startOfToday },
          },
        },
        {
          $group: {
            _id: null,
            salesPaise: { $sum: '$subtotalPaise' },
            orderCount: { $sum: 1 },
          },
        },
      ]),
      CustomerOrderModel.aggregate([
        {
          $match: {
            merchantId: merchant._id,
            status: { $in: paidStatuses },
          },
        },
        {
          $group: {
            _id: null,
            totalRevenuePaise: { $sum: '$subtotalPaise' },
            totalOrders: { $sum: 1 },
            avgOrderValuePaise: { $avg: '$subtotalPaise' },
            uniqueCustomers: { $addToSet: '$customerId' },
          },
        },
      ]),
      OrderPoolModel.countDocuments({
        merchantId: merchant._id,
        status: {
          $in: [
            PoolStatus.OPEN,
            PoolStatus.THRESHOLD_REACHED,
            PoolStatus.PAYMENT_PENDING,
            PoolStatus.CONFIRMED,
            PoolStatus.PREPARING,
            PoolStatus.READY_FOR_DELIVERY,
            PoolStatus.OUT_FOR_DELIVERY,
          ],
        },
      }),
      CustomerOrderModel.countDocuments({
        merchantId: merchant._id,
        status: CustomerOrderStatus.DELIVERED,
      }),
      CustomerOrderModel.countDocuments({
        merchantId: merchant._id,
        status: {
          $in: [
            CustomerOrderStatus.JOINED_POOL,
            CustomerOrderStatus.CONFIRMED,
            CustomerOrderStatus.PREPARING,
            CustomerOrderStatus.READY_FOR_PICKUP,
          ],
        },
      }),
      CustomerOrderModel.aggregate([
        {
          $match: {
            merchantId: merchant._id,
            status: { $in: paidStatuses },
            createdAt: { $gte: thirtyDaysAgo },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            revenuePaise: { $sum: '$subtotalPaise' },
            orders: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      OrderItemModel.aggregate([
        { $match: { merchantId: merchant._id, createdAt: { $gte: thirtyDaysAgo } } },
        {
          $group: {
            _id: '$productId',
            productName: { $first: '$productName' },
            totalQuantity: { $sum: '$quantity' },
            totalRevenuePaise: { $sum: '$lineTotalPaise' },
          },
        },
        { $sort: { totalQuantity: -1 } },
        { $limit: 8 },
      ]),
      CustomerOrderModel.aggregate([
        {
          $match: {
            merchantId: merchant._id,
            status: { $in: paidStatuses },
            createdAt: { $gte: thirtyDaysAgo },
          },
        },
        {
          $group: {
            _id: { $hour: '$createdAt' },
            orders: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      CustomerOrderModel.aggregate([
        {
          $match: {
            merchantId: merchant._id,
            status: { $in: paidStatuses },
          },
        },
        {
          $group: {
            _id: '$customerId',
            orderCount: { $sum: 1 },
          },
        },
        {
          $group: {
            _id: null,
            totalCustomers: { $sum: 1 },
            repeatCustomers: {
              $sum: { $cond: [{ $gte: ['$orderCount', 2] }, 1, 0] },
            },
          },
        },
      ]),
    ]);

    const overview = {
      todaysSalesPaise: todayAgg[0]?.salesPaise ?? 0,
      todaysOrders: todayAgg[0]?.orderCount ?? 0,
      totalOrders: allTimeAgg[0]?.totalOrders ?? 0,
      totalRevenuePaise: allTimeAgg[0]?.totalRevenuePaise ?? 0,
      averageOrderValuePaise: Math.round(allTimeAgg[0]?.avgOrderValuePaise ?? 0),
      activePools: activePoolsCount,
      completedOrders: completedOrdersCount,
      pendingOrders: pendingOrdersCount,
      customerCount: allTimeAgg[0]?.uniqueCustomers?.length ?? 0,
      repeatCustomerCount: repeatCustomerStats[0]?.repeatCustomers ?? 0,
    };

    res.json({
      success: true,
      data: {
        merchantId: merchant._id.toString(),
        merchantName: merchant.name,
        overview,
        dailyRevenue: dailyRevenueSeries.map((d) => ({
          date: d._id,
          revenuePaise: d.revenuePaise,
          orders: d.orders,
        })),
        popularProducts: popularProducts.map((p) => ({
          productId: p._id.toString(),
          name: p.productName,
          quantity: p.totalQuantity,
          revenuePaise: p.totalRevenuePaise,
        })),
        peakHours: peakHours.map((h) => ({
          hour: h._id,
          label: `${String(h._id).padStart(2, '0')}:00`,
          orders: h.orders,
        })),
      },
    });
  }),
);
