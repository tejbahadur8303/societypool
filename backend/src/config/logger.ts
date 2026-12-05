import pino from 'pino';
import { env } from './env.js';

export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.NODE_ENV === 'production' ? 'info' : 'debug',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers["x-razorpay-signature"]',
      '*.password',
      '*.passwordHash',
      '*.otp',
      '*.otpHash',
      '*.token',
      '*.refreshToken',
    ],
    censor: '[REDACTED]',
  },
  base: {
    service: 'societypool-api',
    env: env.NODE_ENV,
  },
});
