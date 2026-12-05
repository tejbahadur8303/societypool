import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { UserModel, type IUser } from '../../models/user.model.js';
import { UserRole, UserSegment } from '../../types/enums.js';
import { ConflictError, UnauthorizedError } from '../../utils/errors.js';
import { recordAuditLog } from '../../services/audit.service.js';
import { createOtpProvider, type OtpDispatchResult } from './otp.provider.js';

const otpProvider = createOtpProvider();

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function signTokens(user: IUser): AuthTokens {
  const accessToken = jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      phone: user.phone,
      type: 'access',
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'] },
  );

  const refreshToken = jwt.sign(
    {
      sub: user._id.toString(),
      type: 'refresh',
      jti: crypto.randomUUID(),
    },
    env.JWT_REFRESH_SECRET,
    { expiresIn: env.JWT_REFRESH_EXPIRES_IN as jwt.SignOptions['expiresIn'] },
  );

  return {
    accessToken,
    refreshToken,
    expiresIn: env.JWT_ACCESS_EXPIRES_IN,
  };
}

function sanitizeUser(user: IUser) {
  return {
    id: user._id.toString(),
    phone: user.phone,
    email: user.email,
    fullName: user.fullName,
    avatarUrl: user.avatarUrl,
    role: user.role,
    segment: user.segment,
    activeCommunityId: user.activeCommunityId?.toString(),
    defaultAddressId: user.defaultAddressId?.toString(),
    isPhoneVerified: user.isPhoneVerified,
    rewardPoints: user.rewardPoints,
    rewardCreditPaise: user.rewardCreditPaise,
    createdAt: user.createdAt,
  };
}

export async function requestOtp(
  phone: string,
  purpose: 'LOGIN' | 'REGISTER',
): Promise<OtpDispatchResult> {
  return otpProvider.dispatchOtp(phone, purpose);
}

export async function verifyOtpAndAuthenticate(params: {
  phone: string;
  otp: string;
  fullName?: string;
  segment?: UserSegment;
  ipAddress?: string;
}) {
  await otpProvider.verifyOtp(params.phone, params.otp);

  let user = await UserModel.findOne({ phone: params.phone });
  let isNewUser = false;

  if (!user) {
    isNewUser = true;
    user = await UserModel.create({
      phone: params.phone,
      fullName: params.fullName?.trim() || 'SocietyPool Neighbour',
      role: UserRole.CUSTOMER,
      segment: params.segment ?? UserSegment.SOCIETY_RESIDENT,
      isPhoneVerified: true,
      isActive: true,
    });
  } else {
    if (!user.isActive) {
      throw new UnauthorizedError('Account is suspended');
    }
    user.isPhoneVerified = true;
    if (params.fullName && params.fullName.trim().length >= 2) {
      user.fullName = params.fullName.trim();
    }
  }

  const tokens = signTokens(user);
  user.refreshTokenHash = hashRefreshToken(tokens.refreshToken);
  user.lastLoginAt = new Date();
  await user.save();

  await recordAuditLog({
    actorUserId: user._id.toString(),
    actorRole: user.role,
    action: isNewUser ? 'USER_REGISTERED_OTP' : 'USER_LOGGED_IN_OTP',
    entityType: 'User',
    entityId: user._id.toString(),
    ipAddress: params.ipAddress,
  });

  return {
    isNewUser,
    user: sanitizeUser(user),
    tokens,
  };
}

export async function registerWithPassword(params: {
  phone: string;
  email?: string;
  password: string;
  fullName: string;
  role?: UserRole;
  segment?: UserSegment;
  ipAddress?: string;
}) {
  const existingPhone = await UserModel.findOne({ phone: params.phone });
  if (existingPhone) {
    throw new ConflictError('An account with this phone number already exists');
  }
  if (params.email) {
    const existingEmail = await UserModel.findOne({ email: params.email.toLowerCase() });
    if (existingEmail) {
      throw new ConflictError('An account with this email already exists');
    }
  }

  // Only CUSTOMER and MERCHANT self-registration via public endpoint; ADMIN/DELIVERY_PARTNER must be provisioned by Admin
  const allowedSelfRoles = [UserRole.CUSTOMER, UserRole.MERCHANT, UserRole.DELIVERY_PARTNER];
  const role =
    params.role && allowedSelfRoles.includes(params.role) ? params.role : UserRole.CUSTOMER;

  const passwordHash = await bcrypt.hash(params.password, 12);

  const user = await UserModel.create({
    phone: params.phone,
    email: params.email?.toLowerCase(),
    passwordHash,
    fullName: params.fullName.trim(),
    role,
    segment:
      params.segment ??
      (role === UserRole.MERCHANT
        ? UserSegment.MERCHANT_OWNER
        : role === UserRole.DELIVERY_PARTNER
          ? UserSegment.DELIVERY_PARTNER
          : UserSegment.SOCIETY_RESIDENT),
    isPhoneVerified: false,
    isActive: true,
  });

  const tokens = signTokens(user);
  user.refreshTokenHash = hashRefreshToken(tokens.refreshToken);
  user.lastLoginAt = new Date();
  await user.save();

  await recordAuditLog({
    actorUserId: user._id.toString(),
    actorRole: user.role,
    action: 'USER_REGISTERED_PASSWORD',
    entityType: 'User',
    entityId: user._id.toString(),
    ipAddress: params.ipAddress,
  });

  return {
    user: sanitizeUser(user),
    tokens,
  };
}

export async function loginWithPassword(params: {
  identifier: string; // email or phone
  password: string;
  ipAddress?: string;
}) {
  const isEmail = params.identifier.includes('@');
  const query = isEmail
    ? { email: params.identifier.toLowerCase().trim() }
    : { phone: params.identifier.trim() };

  const user = await UserModel.findOne(query).select('+passwordHash');
  if (!user || !user.passwordHash) {
    throw new UnauthorizedError('Invalid credentials');
  }

  if (!user.isActive) {
    throw new UnauthorizedError('Account is suspended');
  }

  const valid = await bcrypt.compare(params.password, user.passwordHash);
  if (!valid) {
    throw new UnauthorizedError('Invalid credentials');
  }

  const tokens = signTokens(user);
  user.refreshTokenHash = hashRefreshToken(tokens.refreshToken);
  user.lastLoginAt = new Date();
  await user.save();

  await recordAuditLog({
    actorUserId: user._id.toString(),
    actorRole: user.role,
    action: 'USER_LOGGED_IN_PASSWORD',
    entityType: 'User',
    entityId: user._id.toString(),
    ipAddress: params.ipAddress,
  });

  return {
    user: sanitizeUser(user),
    tokens,
  };
}

export async function refreshAuthTokens(refreshToken: string) {
  let payload: { sub: string; type: string };
  try {
    payload = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET) as { sub: string; type: string };
  } catch {
    throw new UnauthorizedError('Invalid or expired refresh token');
  }

  if (payload.type !== 'refresh' || !payload.sub) {
    throw new UnauthorizedError('Invalid refresh token');
  }

  const user = await UserModel.findById(payload.sub).select('+refreshTokenHash');
  if (!user || !user.isActive || !user.refreshTokenHash) {
    throw new UnauthorizedError('Session expired, please log in again');
  }

  const incomingHash = hashRefreshToken(refreshToken);
  if (incomingHash !== user.refreshTokenHash) {
    // Possible token reuse: revoke active session
    user.refreshTokenHash = undefined;
    await user.save();
    throw new UnauthorizedError('Refresh token revoked');
  }

  const tokens = signTokens(user);
  user.refreshTokenHash = hashRefreshToken(tokens.refreshToken);
  await user.save();

  return {
    user: sanitizeUser(user),
    tokens,
  };
}

export async function logoutUser(userId: string): Promise<void> {
  await UserModel.findByIdAndUpdate(userId, { $unset: { refreshTokenHash: 1 } });
}
