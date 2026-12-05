import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { NotificationModel } from '../../models/notification.model.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const notificationsRouter = Router();

notificationsRouter.use(authenticate);

notificationsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const [notifications, unreadCount] = await Promise.all([
      NotificationModel.find({ userId: req.user!.userId })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      NotificationModel.countDocuments({ userId: req.user!.userId, isRead: false }),
    ]);

    res.json({
      success: true,
      data: {
        notifications,
        unreadCount,
      },
    });
  }),
);

notificationsRouter.patch(
  '/:notificationId/read',
  asyncHandler(async (req, res) => {
    await NotificationModel.findOneAndUpdate(
      { _id: req.params.notificationId, userId: req.user!.userId },
      { $set: { isRead: true, readAt: new Date() } },
    );
    res.json({ success: true, data: { read: true } });
  }),
);

notificationsRouter.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    await NotificationModel.updateMany(
      { userId: req.user!.userId, isRead: false },
      { $set: { isRead: true, readAt: new Date() } },
    );
    res.json({ success: true, data: { readAll: true } });
  }),
);
