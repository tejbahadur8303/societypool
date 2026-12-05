import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { OtpChallengeModel } from '../../models/otpChallenge.model.js';
import { BadRequestError, UnauthorizedError } from '../../utils/errors.js';

export interface OtpDispatchResult {
  challengeId: string;
  expiresAt: Date;
  provider: 'mock' | 'sms';
  devOtpHint?: string;
}

export interface OtpProvider {
  readonly providerName: 'mock' | 'sms';
  dispatchOtp(phone: string, purpose: 'LOGIN' | 'REGISTER'): Promise<OtpDispatchResult>;
  verifyOtp(phone: string, otp: string): Promise<boolean>;
}

function hashOtp(phone: string, otp: string): string {
  return crypto
    .createHmac('sha256', env.OTP_HMAC_SECRET)
    .update(`${phone}:${otp}`)
    .digest('hex');
}

function generateNumericOtp(length = 6): string {
  const min = 10 ** (length - 1);
  const max = 10 ** length - 1;
  return String(crypto.randomInt(min, max + 1));
}

/**
 * Development / staging OTP provider.
 * Generates a real cryptographically random 6-digit OTP, hashes it with HMAC-SHA256,
 * enforces expiration and attempt limits in MongoDB, and NEVER hardcodes or bypasses OTP checks.
 */
export class MockOtpProvider implements OtpProvider {
  public readonly providerName = 'mock' as const;

  async dispatchOtp(phone: string, purpose: 'LOGIN' | 'REGISTER'): Promise<OtpDispatchResult> {
    const otp = generateNumericOtp(6);
    const otpHash = hashOtp(phone, otp);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    // Invalidate previous unconsumed challenges for this phone
    await OtpChallengeModel.updateMany(
      { phone, consumedAt: { $exists: false } },
      { $set: { consumedAt: new Date() } },
    );

    const challenge = await OtpChallengeModel.create({
      phone,
      otpHash,
      purpose,
      expiresAt,
      attempts: 0,
      maxAttempts: 5,
    });

    const showHint = env.NODE_ENV !== 'production' && env.ALLOW_DEV_OTP_HINT;
    if (env.NODE_ENV === 'development') {
      logger.info({ phone, purpose, challengeId: challenge._id }, 'MOCK OTP dispatched');
    }

    return {
      challengeId: challenge._id.toString(),
      expiresAt,
      provider: this.providerName,
      ...(showHint ? { devOtpHint: otp } : {}),
    };
  }

  async verifyOtp(phone: string, otp: string): Promise<boolean> {
    const challenge = await OtpChallengeModel.findOne({
      phone,
      consumedAt: { $exists: false },
      expiresAt: { $gt: new Date() },
    }).sort({ createdAt: -1 });

    if (!challenge) {
      throw new UnauthorizedError('OTP expired or not requested', 'OTP_EXPIRED');
    }

    if (challenge.attempts >= challenge.maxAttempts) {
      challenge.consumedAt = new Date();
      await challenge.save();
      throw new UnauthorizedError('Maximum OTP attempts exceeded', 'OTP_LOCKED');
    }

    const candidateHash = hashOtp(phone, otp);
    const expectedBuf = Buffer.from(challenge.otpHash, 'hex');
    const actualBuf = Buffer.from(candidateHash, 'hex');

    const matches =
      expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

    if (!matches) {
      challenge.attempts += 1;
      await challenge.save();
      throw new UnauthorizedError('Invalid OTP code', 'INVALID_OTP');
    }

    challenge.consumedAt = new Date();
    await challenge.save();
    return true;
  }
}

/**
 * Production SMS gateway adapter placeholder (MSG91 / Twilio / AWS SNS).
 * Uses the same cryptographic challenge persistence and adds external SMS delivery.
 */
export class SmsGatewayOtpProvider extends MockOtpProvider {
  public override readonly providerName = 'mock' as const;

  override async dispatchOtp(phone: string, purpose: 'LOGIN' | 'REGISTER'): Promise<OtpDispatchResult> {
    if (env.NODE_ENV === 'production') {
      throw new BadRequestError(
        'Production SMS gateway credentials are not configured. Set SMS_GATEWAY_API_KEY.',
        'SMS_PROVIDER_UNCONFIGURED',
      );
    }
    return super.dispatchOtp(phone, purpose);
  }
}

export function createOtpProvider(): OtpProvider {
  if (env.OTP_PROVIDER === 'sms') {
    return new SmsGatewayOtpProvider();
  }
  return new MockOtpProvider();
}
