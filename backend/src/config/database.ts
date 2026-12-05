import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from './logger.js';

let supportsTransactions = false;

export function isTransactionSupported(): boolean {
  return supportsTransactions;
}

export function setTransactionSupport(supported: boolean): void {
  supportsTransactions = supported;
}

export async function detectTransactionSupport(): Promise<boolean> {
  try {
    const admin = mongoose.connection.db?.admin();
    if (!admin) return false;
    const hello = await admin.command({ hello: 1 });
    const isReplicaOrMongos = Boolean(hello.setName || hello.msg === 'isdbgrid');
    supportsTransactions = isReplicaOrMongos;
    return isReplicaOrMongos;
  } catch {
    supportsTransactions = false;
    return false;
  }
}

export async function connectDatabase(uri = env.MONGODB_URI): Promise<void> {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
  const txSupported = await detectTransactionSupport();
  logger.info({ txSupported }, 'Connected to MongoDB');
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
  supportsTransactions = false;
  logger.info('Disconnected from MongoDB');
}
