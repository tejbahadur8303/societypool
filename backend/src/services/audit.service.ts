import { Types } from 'mongoose';
import { logger } from '../config/logger.js';
import { AuditLogModel } from '../models/auditLog.model.js';

export interface AuditEntry {
  actorUserId?: string;
  actorRole?: string;
  action: string;
  entityType: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}

export async function recordAuditLog(entry: AuditEntry): Promise<void> {
  try {
    await AuditLogModel.create({
      actorUserId: entry.actorUserId ? new Types.ObjectId(entry.actorUserId) : undefined,
      actorRole: entry.actorRole,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      metadata: entry.metadata,
      ipAddress: entry.ipAddress,
    });
  } catch (err) {
    logger.warn({ err, entry }, 'Failed to persist audit log');
  }
}
