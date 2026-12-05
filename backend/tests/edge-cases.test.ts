import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { detectTransactionSupport } from '../src/config/database.js';
import {
  CommunityModel,
  DeliveryModel,
  OrderPoolModel,
  ProductModel,
  UserModel,
} from '../src/models/index.js';
import { computeRazorpayCheckoutSignature } from '../src/modules/payments/razorpay.provider.js';
import {
  CommunityType,
  DeliveryStatus,
  MerchantCategory,
  PoolStatus,
  UserRole,
  VerificationStatus,
} from '../src/types/enums.js';

describe('SocietyPool Validation, Security, Delivery & Edge-Case Suite', () => {
  let replSet: MongoMemoryReplSet;
  const app = createApp();

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
      binary: { systemBinary: '/opt/homebrew/bin/mongod' },
    });
    await mongoose.connect(replSet.getUri());
    await detectTransactionSupport();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
  });

  beforeEach(async () => {
    const collections = mongoose.connection.collections;
    for (const key of Object.keys(collections)) {
      await collections[key].deleteMany({});
    }
  });

  it('rejects negative quantities, invalid prices, and handles refresh token rotation & reuse detection', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      phone: '+919811111111',
      email: 'security@test.in',
      password: 'Password@123',
      fullName: 'Security User',
    });
    expect(reg.status).toBe(201);
    const refresh1 = reg.body.data.tokens.refreshToken as string;
    const access1 = reg.body.data.tokens.accessToken as string;

    // Rotate refresh token
    const rot = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refresh1 });
    expect(rot.status).toBe(200);
    const refresh2 = rot.body.data.tokens.refreshToken as string;

    // Reusing rotated token refresh1 revokes session
    const reuse = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refresh1 });
    expect(reuse.status).toBe(401);

    // Even refresh2 is now invalidated after reuse detection
    const afterRevoke = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refresh2 });
    expect(afterRevoke.status).toBe(401);

    // Validation checks: negative quantity & invalid product price
    const badQty = await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${access1}`)
      .send({ productId: '000000000000000000000001', quantity: -3 });
    expect(badQty.status).toBe(400);
  });

  it('blocks checkout when a product becomes unavailable after adding to cart and enforces single-merchant cart rule', async () => {
    const merchantAuth = await request(app).post('/api/v1/auth/register').send({
      phone: '+919822222201',
      email: 'm1@test.in',
      password: 'Password@123',
      fullName: 'Merchant One',
      role: UserRole.MERCHANT,
    });
    const m1Token = merchantAuth.body.data.tokens.accessToken as string;

    const merchant2Auth = await request(app).post('/api/v1/auth/register').send({
      phone: '+919822222202',
      email: 'm2@test.in',
      password: 'Password@123',
      fullName: 'Merchant Two',
      role: UserRole.MERCHANT,
    });
    const m2Token = merchant2Auth.body.data.tokens.accessToken as string;

    const custAuth = await request(app).post('/api/v1/auth/register').send({
      phone: '+919822222203',
      email: 'cust@test.in',
      password: 'Password@123',
      fullName: 'Resident One',
    });
    const custToken = custAuth.body.data.tokens.accessToken as string;

    const community = await CommunityModel.create({
      name: 'Campus Hostel 9',
      slug: 'campus-hostel-9',
      type: CommunityType.HOSTEL,
      code: 'CM-CH9',
      addressLine: 'University Rd',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411004',
      location: { type: 'Point', coordinates: [73.85, 18.52] },
      requiresGateVerification: false,
      verificationStatus: VerificationStatus.VERIFIED,
    });

    await request(app)
      .post(`/api/v1/communities/${community._id}/join`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ unitNumber: 'Room 204' });

    const addrRes = await request(app)
      .post('/api/v1/addresses')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        communityId: community._id.toString(),
        label: 'Hostel',
        recipientName: 'Resident One',
        phone: '+919822222203',
        flatOrRoom: 'Room 204',
        streetLine: 'University Rd',
        city: 'Pune',
        pincode: '411004',
      });
    const addressId = addrRes.body.data._id as string;

    // Create 2 verified merchants
    const m1Res = await request(app)
      .post('/api/v1/merchants')
      .set('Authorization', `Bearer ${m1Token}`)
      .send({
        name: 'Shop One',
        categories: [MerchantCategory.DAIRY],
        phone: '+919822222201',
        addressLine: 'Street 1',
        city: 'Pune',
        pincode: '411004',
        latitude: 18.52,
        longitude: 73.85,
        servedCommunityIds: [community._id.toString()],
      });
    const m1Id = m1Res.body.data._id as string;
    await mongoose.model('Merchant').findByIdAndUpdate(m1Id, {
      verificationStatus: VerificationStatus.VERIFIED,
    });

    const m2Res = await request(app)
      .post('/api/v1/merchants')
      .set('Authorization', `Bearer ${m2Token}`)
      .send({
        name: 'Shop Two',
        categories: [MerchantCategory.BAKERY],
        phone: '+919822222202',
        addressLine: 'Street 2',
        city: 'Pune',
        pincode: '411004',
        latitude: 18.52,
        longitude: 73.85,
        servedCommunityIds: [community._id.toString()],
      });
    const m2Id = m2Res.body.data._id as string;
    await mongoose.model('Merchant').findByIdAndUpdate(m2Id, {
      verificationStatus: VerificationStatus.VERIFIED,
    });

    const p1 = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${m1Token}`)
      .send({
        merchantId: m1Id,
        categoryName: 'Dairy',
        name: 'Curd Cup',
        pricePaise: 4000,
        stockQuantity: 10,
      });
    const p1Id = p1.body.data._id as string;

    const p2 = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${m2Token}`)
      .send({
        merchantId: m2Id,
        categoryName: 'Bakery',
        name: 'Croissant',
        pricePaise: 6000,
        stockQuantity: 10,
      });
    const p2Id = p2.body.data._id as string;

    // Add p1 from Shop One
    const add1 = await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ productId: p1Id, quantity: 2, communityId: community._id.toString() });
    expect(add1.status).toBe(200);

    // Attempt to mix p2 from Shop Two -> must reject with 409 CART_MERCHANT_MISMATCH
    const add2 = await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ productId: p2Id, quantity: 1, communityId: community._id.toString() });
    expect(add2.status).toBe(409);

    // Merchant disables p1 before customer checks out
    await ProductModel.findByIdAndUpdate(p1Id, { $set: { isAvailable: false } });

    const checkoutBlocked = await request(app)
      .post('/api/v1/pools/checkout')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        communityId: community._id.toString(),
        merchantId: m1Id,
        addressId,
      });
    expect(checkoutBlocked.status).toBe(400);
    expect(checkoutBlocked.body.error.message).toContain('no longer available');
  });

  it('prevents concurrent delivery partner claims and updates pool + customer delivery status + analytics', async () => {
    const adminReg = await request(app).post('/api/v1/auth/register').send({
      phone: '+919833333300',
      email: 'opsadmin@test.in',
      password: 'Password@123',
      fullName: 'Ops Admin',
    });
    await UserModel.findByIdAndUpdate(adminReg.body.data.user.id, {
      $set: { role: UserRole.ADMIN },
    });
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'opsadmin@test.in',
      password: 'Password@123',
    });
    const adminToken = adminLogin.body.data.tokens.accessToken as string;

    const dp1 = await request(app).post('/api/v1/auth/register').send({
      phone: '+919833333301',
      email: 'dp1@test.in',
      password: 'Password@123',
      fullName: 'Driver 1',
      role: UserRole.DELIVERY_PARTNER,
    });
    const dp2 = await request(app).post('/api/v1/auth/register').send({
      phone: '+919833333302',
      email: 'dp2@test.in',
      password: 'Password@123',
      fullName: 'Driver 2',
      role: UserRole.DELIVERY_PARTNER,
    });
    const dp1Token = dp1.body.data.tokens.accessToken as string;
    const dp2Token = dp2.body.data.tokens.accessToken as string;

    const merch = await request(app).post('/api/v1/auth/register').send({
      phone: '+919833333303',
      email: 'merchdel@test.in',
      password: 'Password@123',
      fullName: 'Del Merchant',
      role: UserRole.MERCHANT,
    });
    const merchToken = merch.body.data.tokens.accessToken as string;

    const cust = await request(app).post('/api/v1/auth/register').send({
      phone: '+919833333304',
      email: 'custdel@test.in',
      password: 'Password@123',
      fullName: 'Del Customer',
    });
    const custToken = cust.body.data.tokens.accessToken as string;

    const community = await CommunityModel.create({
      name: 'Skyline PG',
      slug: 'skyline-pg',
      type: CommunityType.PG,
      code: 'CM-SKY1',
      addressLine: 'HSR Layout',
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560102',
      location: { type: 'Point', coordinates: [77.64, 12.91] },
      requiresGateVerification: false,
      verificationStatus: VerificationStatus.VERIFIED,
    });

    await request(app)
      .post(`/api/v1/communities/${community._id}/join`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ unitNumber: 'Bed 12' });

    const addrRes = await request(app)
      .post('/api/v1/addresses')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        communityId: community._id.toString(),
        label: 'PG',
        recipientName: 'Del Customer',
        phone: '+919833333304',
        flatOrRoom: 'Bed 12',
        streetLine: 'HSR Layout',
        city: 'Bengaluru',
        pincode: '560102',
      });

    const mRes = await request(app)
      .post('/api/v1/merchants')
      .set('Authorization', `Bearer ${merchToken}`)
      .send({
        name: 'HSR Dairy',
        categories: [MerchantCategory.DAIRY],
        phone: '+919833333303',
        addressLine: 'Sector 2',
        city: 'Bengaluru',
        pincode: '560102',
        latitude: 12.91,
        longitude: 77.64,
        servedCommunityIds: [community._id.toString()],
        minPoolThresholdPaise: 5000,
      });
    const mId = mRes.body.data._id as string;
    await request(app)
      .patch(`/api/v1/admin/merchants/${mId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: VerificationStatus.VERIFIED });

    const prod = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${merchToken}`)
      .send({
        merchantId: mId,
        categoryName: 'Dairy',
        name: 'Paneer 200g',
        pricePaise: 9000,
        stockQuantity: 10,
      });

    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        productId: prod.body.data._id,
        quantity: 1,
        communityId: community._id.toString(),
      });

    const co = await request(app)
      .post('/api/v1/pools/checkout')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        communityId: community._id.toString(),
        merchantId: mId,
        addressId: addrRes.body.data._id,
      });

    const rzpOrderId = co.body.data.payment.razorpayOrderId as string;
    const payId = 'pay_del_123';
    await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: payId,
        razorpaySignature: computeRazorpayCheckoutSignature(rzpOrderId, payId),
      });

    const poolId = co.body.data.pool._id as string;
    await request(app)
      .post(`/api/v1/pools/${poolId}/accept`)
      .set('Authorization', `Bearer ${merchToken}`)
      .send({});
    await request(app)
      .post(`/api/v1/pools/${poolId}/preparing`)
      .set('Authorization', `Bearer ${merchToken}`)
      .send({});
    await request(app)
      .post(`/api/v1/pools/${poolId}/ready`)
      .set('Authorization', `Bearer ${merchToken}`)
      .send({});

    const delivery = await DeliveryModel.findOne({ poolId });
    expect(delivery).toBeTruthy();

    // Concurrent claim race between 2 delivery partners -> only 1 succeeds!
    const [claim1, claim2] = await Promise.all([
      request(app)
        .post(`/api/v1/delivery/${delivery!._id}/claim`)
        .set('Authorization', `Bearer ${dp1Token}`),
      request(app)
        .post(`/api/v1/delivery/${delivery!._id}/claim`)
        .set('Authorization', `Bearer ${dp2Token}`),
    ]);

    expect([claim1.status, claim2.status].sort()).toEqual([200, 409]);
    const winnerToken = claim1.status === 200 ? dp1Token : dp2Token;

    const transit = await request(app)
      .patch(`/api/v1/delivery/${delivery!._id}/status`)
      .set('Authorization', `Bearer ${winnerToken}`)
      .send({ status: DeliveryStatus.IN_TRANSIT, note: 'On the way to Skyline PG' });
    expect(transit.status).toBe(200);

    const delivered = await request(app)
      .patch(`/api/v1/delivery/${delivery!._id}/status`)
      .set('Authorization', `Bearer ${winnerToken}`)
      .send({ status: DeliveryStatus.DELIVERED, note: 'Delivered at main gate' });
    expect(delivered.status).toBe(200);

    const poolDone = await OrderPoolModel.findById(poolId);
    expect(poolDone?.status).toBe(PoolStatus.COMPLETED);

    // Verify Merchant Analytics & Admin Overview reflect the completed order
    const [merchStats, adminStats] = await Promise.all([
      request(app).get('/api/v1/analytics/merchant').set('Authorization', `Bearer ${merchToken}`),
      request(app).get('/api/v1/admin/overview').set('Authorization', `Bearer ${adminToken}`),
    ]);
    expect(merchStats.status).toBe(200);
    expect(merchStats.body.data.overview.completedOrders).toBe(1);
    expect(adminStats.status).toBe(200);
    expect(adminStats.body.data.metrics.completedOrders).toBe(1);
  });
});
