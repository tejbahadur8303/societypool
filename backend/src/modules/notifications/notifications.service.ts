import { Types } from 'mongoose';
import { logger } from '../../config/logger.js';
import { NotificationModel } from '../../models/notification.model.js';
import { emitUserEvent } from '../../sockets/socket.server.js';
import { NotificationType } from '../../types/enums.js';

export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

export async function sendNotification(input: CreateNotificationInput): Promise<void> {
  try {
    const doc = await NotificationModel.create({
      userId: new Types.ObjectId(input.userId),
      type: input.type,
      title: input.title,
      body: input.body,
      data: input.data,
    });

    emitUserEvent(input.userId, 'notification:new', {
      id: doc._id.toString(),
      type: doc.type,
      title: doc.title,
      body: doc.body,
      data: doc.data,
      createdAt: doc.createdAt,
    });
  } catch (err) {
    logger.warn({ err, input }, 'Failed to send notification');
  }
}

export async function notifyPoolParticipants(
  userIds: Array<string | Types.ObjectId>,
  params: {
    type: NotificationType;
    title: string;
    body: string;
    data?: Record<string, unknown>;
  },
): Promise<void> {
  const uniqueIds = [...new Set(userIds.map((id) => id.toString()))];
  await Promise.all(
    uniqueIds.map((userId) =>
      sendNotification({
        userId,
        ...params,
      }),
    ),
  );
}
