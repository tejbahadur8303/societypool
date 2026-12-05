import mongoose, { type ClientSession } from 'mongoose';
import { isTransactionSupported } from '../config/database.js';

/**
 * Runs a unit of work inside a MongoDB ACID transaction when connected to a
 * replica set / MongoDB Atlas / MongoMemoryReplSet. On a standalone local
 * MongoDB instance, executes without a multi-doc session while preserving
 * atomic document-level operations.
 */
export async function runInTransaction<T>(
  work: (session: ClientSession | null) => Promise<T>,
): Promise<T> {
  if (!isTransactionSupported()) {
    return work(null);
  }

  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
