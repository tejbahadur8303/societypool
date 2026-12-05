import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().default('0.0.0.0'),
  MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/societypool'),
  JWT_ACCESS_SECRET: z
    .string()
    .min(16)
    .default('dev-only-access-secret-change-in-production'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16)
    .default('dev-only-refresh-secret-change-in-production'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  OTP_PROVIDER: z.enum(['mock', 'sms']).default('mock'),
  OTP_HMAC_SECRET: z
    .string()
    .min(16)
    .default('dev-only-otp-hmac-secret-change-in-production'),
  ALLOW_DEV_OTP_HINT: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173,http://localhost:5174,http://localhost:3000'),
  RAZORPAY_MODE: z.enum(['mock', 'live']).default('mock'),
  RAZORPAY_KEY_ID: z.string().default('rzp_test_societypool_dev'),
  RAZORPAY_KEY_SECRET: z.string().default('rzp_secret_societypool_dev'),
  RAZORPAY_WEBHOOK_SECRET: z.string().default('rzp_webhook_secret_societypool_dev'),
  PLATFORM_COMMISSION_BPS: z.coerce.number().int().min(0).max(5000).default(500),
  POOL_EXPIRY_SWEEP_INTERVAL_MS: z.coerce.number().int().min(1000).default(30000),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
export type Env = typeof env;
