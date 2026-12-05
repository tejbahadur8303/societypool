import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { detectTransactionSupport } from '../src/config/database.js';
import {
  AddressModel,
  CommunityModel,
  CustomerOrderModel,
  MembershipModel,
  MerchantModel,
  OrderPoolModel,
  PaymentModel,
  ProductModel,
  RefundModel,
  UserModel,
} from '../src/models/index.js';
import {
  computeRazorpayCheckoutSignature,
  computeRazorpayWebhookSignature,
} from '../src/modules/payments/razorpay.provider.js';
import { sweepExpiredPools } from '../src/modules/pools/pools.service.js';
import {
  CommunityType,
  CustomerOrderStatus,
  MembershipStatus,
  MerchantCategory,
  PaymentStatus,
  PoolStatus,
  RefundStatus,
  UserRole,
  UserSegment,
  VerificationStatus,
} from '../src/types/enums.js';

describe('SocietyPool End-to-End Backend & Pooling Engine Suite', () => {
  let replSet: MongoMemoryReplSet;
  const app = createApp();

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
      binary: { systemBinary: '/opt/homebrew/bin/mongod' },
    });
    const uri = replSet.getUri();
    await mongoose.connect(uri);
    const txSupported = await detectTransactionSupport();
    expect(txSupported).toBe(true);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) {
      await replSet.stop();
    }
  });

  beforeEach(async () => {
    const collections = mongoose.connection.collections;
    for (const key of Object.keys(collections)) {
      await collections[key].deleteMany({});
    }
  });

  async function setupWorld() {
    // Create Admin, Merchant Owner, and 3 Customers via auth endpoints
    const adminRes = await request(app).post('/api/v1/auth/register').send({
      phone: '+919900000010',
      email: 'admin@test.in',
      password: 'Password@123',
      fullName: 'Platform Admin',
    });
    expect(adminRes.status).toBe(201);
    const adminUser = await UserModel.findByIdAndUpdate(
      adminRes.body.data.user.id,
      { $set: { role: UserRole.ADMIN } },
      { new: true },
    );

    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'admin@test.in',
      password: 'Password@123',
    });
    const adminToken = adminLogin.body.data.tokens.accessToken as string;

    const merchantAuth = await request(app).post('/api/v1/auth/register').send({
      phone: '+919900000020',
      email: 'kirana@test.in',
      password: 'Password@123',
      fullName: 'Kirana Owner',
      role: UserRole.MERCHANT,
    });
    expect(merchantAuth.status).toBe(201);
    const merchantToken = merchantAuth.body.data.tokens.accessToken as string;

    // Customer OTP flow
    async function onboardCustomer(phone: string, fullName: string, flat: string) {
      const otpReq = await request(app)
        .post('/api/v1/auth/otp/request')
        .send({ phone, purpose: 'REGISTER' });
      expect(otpReq.status).toBe(200);
      const otp = otpReq.body.data.devOtpHint as string;
      expect(otp).toMatch(/^\d{6}$/);

      // Ensure wrong OTP fails (never bypassed!)
      const badVerify = await request(app)
        .post('/api/v1/auth/otp/verify')
        .send({ phone, otp: '000000', fullName });
      if (otp !== '000000') {
        expect(badVerify.status).toBe(401);
      }

      const verify = await request(app)
        .post('/api/v1/auth/otp/verify')
        .send({ phone, otp, fullName, segment: UserSegment.SOCIETY_RESIDENT });
      expect(verify.status).toBe(200);
      return {
        id: verify.body.data.user.id as string,
        token: verify.body.data.tokens.accessToken as string,
        flat,
      };
    }

    const custA = await onboardCustomer('+919800000001', 'Customer A', 'A-101');
    const custB = await onboardCustomer('+919800000002', 'Customer B', 'A-102');
    const custC = await onboardCustomer('+919800000003', 'Customer C', 'B-201');

    // Create & verify Community
    const community = await CommunityModel.create({
      name: 'Emerald Heights',
      slug: 'emerald-heights',
      type: CommunityType.APARTMENT_SOCIETY,
      code: 'CM-EMR01',
      addressLine: 'Outer Ring Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560103',
      location: { type: 'Point', coordinates: [77.68, 12.93] },
      requiresGateVerification: false,
      verificationStatus: VerificationStatus.VERIFIED,
    });

    // Join community & add addresses for all 3 customers
    const addresses: Record<string, string> = {};
    for (const c of [custA, custB, custC]) {
      const joinRes = await request(app)
        .post(`/api/v1/communities/${community._id}/join`)
        .set('Authorization', `Bearer ${c.token}`)
        .send({ unitNumber: c.flat, blockOrWing: 'Block A' });
      expect(joinRes.status).toBe(201);
      expect(joinRes.body.data.status).toBe(MembershipStatus.APPROVED);

      const addrRes = await request(app)
        .post('/api/v1/addresses')
        .set('Authorization', `Bearer ${c.token}`)
        .send({
          communityId: community._id.toString(),
          label: 'Home',
          recipientName: c.flat,
          phone: '+919800000001',
          flatOrRoom: c.flat,
          streetLine: 'Emerald Heights',
          city: 'Bengaluru',
          pincode: '560103',
        });
      expect(addrRes.status).toBe(201);
      addresses[c.id] = addrRes.body.data._id;
    }

    // Merchant registers & Admin verifies
    const merchRes = await request(app)
      .post('/api/v1/merchants')
      .set('Authorization', `Bearer ${merchantToken}`)
      .send({
        name: 'NeighbourFresh Mart',
        description: 'Milk, snacks & groceries',
        categories: [MerchantCategory.GROCERY, MerchantCategory.DAIRY],
        phone: '+919900000020',
        addressLine: 'Gate 1 Road',
        city: 'Bengaluru',
        pincode: '560103',
        latitude: 12.931,
        longitude: 77.681,
        servedCommunityIds: [community._id.toString()],
        minPoolThresholdPaise: 25000, // ₹250 exact scenario from prompt!
        baseDeliveryFeePaise: 3000, // ₹30
        pooledDeliveryFeePaise: 0, // Free once ₹250 reached!
        maxPoolParticipants: 5,
      });
    expect(merchRes.status).toBe(201);
    const merchantId = merchRes.body.data._id as string;

    const verifyMerch = await request(app)
      .patch(`/api/v1/admin/merchants/${merchantId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: VerificationStatus.VERIFIED });
    expect(verifyMerch.status).toBe(200);

    // Merchant creates 3 products matching prompt example: ₹30 milk, ₹70 snacks, ₹150 groceries
    async function createProduct(name: string, pricePaise: number, categoryName: string) {
      const p = await request(app)
        .post('/api/v1/products')
        .set('Authorization', `Bearer ${merchantToken}`)
        .send({
          merchantId,
          categoryName,
          name,
          pricePaise,
          stockQuantity: 20,
        });
      expect(p.status).toBe(201);
      return p.body.data._id as string;
    }

    const milkId = await createProduct('Fresh Milk 500ml', 3000, 'Dairy');
    const snacksId = await createProduct('Masala Snacks', 7000, 'Snacks');
    const groceriesId = await createProduct('Daily Groceries Pack', 15000, 'Grocery');

    return {
      adminUser,
      adminToken,
      merchantToken,
      merchantId,
      communityId: community._id.toString(),
      custA,
      custB,
      custC,
      addresses,
      milkId,
      snacksId,
      groceriesId,
    };
  }

  async function checkoutAndPay(params: {
    token: string;
    communityId: string;
    merchantId: string;
    addressId: string;
    productId: string;
    quantity?: number;
    targetPoolId?: string;
    createNewPool?: boolean;
  }) {
    const addCart = await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${params.token}`)
      .send({
        productId: params.productId,
        quantity: params.quantity ?? 1,
        communityId: params.communityId,
      });
    expect(addCart.status).toBe(200);

    const checkout = await request(app)
      .post('/api/v1/pools/checkout')
      .set('Authorization', `Bearer ${params.token}`)
      .send({
        communityId: params.communityId,
        merchantId: params.merchantId,
        addressId: params.addressId,
        targetPoolId: params.targetPoolId,
        createNewPool: params.createNewPool,
      });
    expect(checkout.status).toBe(201);

    const { razorpayOrderId } = checkout.body.data.payment;
    const razorpayPaymentId = `pay_${Math.random().toString(36).slice(2, 12)}`;
    const razorpaySignature = computeRazorpayCheckoutSignature(razorpayOrderId, razorpayPaymentId);

    const verify = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${params.token}`)
      .send({
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
      });

    return { checkout: checkout.body.data, verify };
  }

  it('executes the core 3-neighbour pooling scenario (₹30 + ₹70 + ₹150 = ₹250 threshold), verifies delivery rebates, merchant lifecycle & authorization', async () => {
    const w = await setupWorld();

    // Customer A orders ₹30 milk -> opens pool (not yet threshold)
    const resA = await checkoutAndPay({
      token: w.custA.token,
      communityId: w.communityId,
      merchantId: w.merchantId,
      addressId: w.addresses[w.custA.id],
      productId: w.milkId,
    });
    expect(resA.verify.status).toBe(200);
    const poolId = resA.verify.body.data.pool._id as string;
    expect(resA.verify.body.data.pool.status).toBe(PoolStatus.OPEN);
    expect(resA.verify.body.data.pool.confirmedAmountPaise).toBe(3000);
    expect(resA.verify.body.data.pool.participantCount).toBe(1);
    expect(resA.verify.body.data.order.deliveryFeePaise).toBe(3000); // paid base ₹30 delivery deposit

    // Customer B orders ₹70 snacks -> smart-matches same pool -> total ₹100
    const resB = await checkoutAndPay({
      token: w.custB.token,
      communityId: w.communityId,
      merchantId: w.merchantId,
      addressId: w.addresses[w.custB.id],
      productId: w.snacksId,
    });
    expect(resB.verify.status).toBe(200);
    expect(resB.verify.body.data.pool._id).toBe(poolId);
    expect(resB.verify.body.data.pool.status).toBe(PoolStatus.OPEN);
    expect(resB.verify.body.data.pool.confirmedAmountPaise).toBe(10000);
    expect(resB.verify.body.data.pool.participantCount).toBe(2);

    // Customer C orders ₹150 groceries -> exact threshold ₹250 reached!
    const resC = await checkoutAndPay({
      token: w.custC.token,
      communityId: w.communityId,
      merchantId: w.merchantId,
      addressId: w.addresses[w.custC.id],
      productId: w.groceriesId,
    });
    expect(resC.verify.status).toBe(200);
    expect(resC.verify.body.data.pool._id).toBe(poolId);
    expect(resC.verify.body.data.pool.status).toBe(PoolStatus.THRESHOLD_REACHED);
    expect(resC.verify.body.data.pool.confirmedAmountPaise).toBe(25000);
    expect(resC.verify.body.data.pool.participantCount).toBe(3);
    expect(resC.verify.body.data.pool.deliveryEligible).toBe(true);
    expect(resC.verify.body.data.thresholdJustReached).toBe(true);
    expect(resC.verify.body.data.order.deliveryFeePaise).toBe(0); // Free delivery!

    // Earlier customers A & B got ₹30 delivery rebate credited!
    const updatedA = await UserModel.findById(w.custA.id);
    const updatedB = await UserModel.findById(w.custB.id);
    expect(updatedA?.rewardCreditPaise).toBe(3000);
    expect(updatedB?.rewardCreditPaise).toBe(3000);

    // Customer cannot access Admin endpoints (RBAC check)
    const forbiddenAdmin = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${w.custA.token}`);
    expect(forbiddenAdmin.status).toBe(403);

    // Merchant views aggregated pool with separated customer sub-orders and processes full lifecycle
    const poolDetail = await request(app)
      .get(`/api/v1/pools/${poolId}`)
      .set('Authorization', `Bearer ${w.merchantToken}`);
    expect(poolDetail.status).toBe(200);
    expect(poolDetail.body.data.subOrders).toHaveLength(3);

    for (const action of ['accept', 'preparing', 'ready', 'handover', 'complete']) {
      const actRes = await request(app)
        .post(`/api/v1/pools/${poolId}/${action}`)
        .set('Authorization', `Bearer ${w.merchantToken}`)
        .send({});
      expect(actRes.status).toBe(200);
    }

    const finalPool = await OrderPoolModel.findById(poolId);
    expect(finalPool?.status).toBe(PoolStatus.COMPLETED);
  });

  it('prevents unpaid or failed payments from counting toward pool threshold and blocks tampered signatures', async () => {
    const w = await setupWorld();

    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${w.custA.token}`)
      .send({ productId: w.groceriesId, quantity: 2, communityId: w.communityId });

    const checkout = await request(app)
      .post('/api/v1/pools/checkout')
      .set('Authorization', `Bearer ${w.custA.token}`)
      .send({
        communityId: w.communityId,
        merchantId: w.merchantId,
        addressId: w.addresses[w.custA.id],
      });
    expect(checkout.status).toBe(201);
    const { pool, payment } = checkout.body.data;

    // Tampered Razorpay signature must be rejected
    const badSig = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${w.custA.token}`)
      .send({
        razorpayOrderId: payment.razorpayOrderId,
        razorpayPaymentId: 'pay_fake123',
        razorpaySignature: 'tampered_signature_hex_value',
      });
    expect(badSig.status).toBe(400);

    // Mark payment failed
    const failRes = await request(app)
      .post('/api/v1/payments/failure')
      .set('Authorization', `Bearer ${w.custA.token}`)
      .send({ razorpayOrderId: payment.razorpayOrderId, reason: 'Bank declined' });
    expect(failRes.status).toBe(200);

    const dbPool = await OrderPoolModel.findById(pool._id);
    expect(dbPool?.confirmedAmountPaise).toBe(0);
    expect(dbPool?.participantCount).toBe(0);
    expect(dbPool?.status).toBe(PoolStatus.OPEN);
  });

  it('prevents double-joining the same pool and handles concurrent joins up to maxParticipants safely', async () => {
    const w = await setupWorld();

    // Limit pool capacity to 2 participants to test concurrent join race
    await MerchantModel.findByIdAndUpdate(w.merchantId, { $set: { maxPoolParticipants: 2 } });

    const resA = await checkoutAndPay({
      token: w.custA.token,
      communityId: w.communityId,
      merchantId: w.merchantId,
      addressId: w.addresses[w.custA.id],
      productId: w.milkId,
    });
    const poolId = resA.verify.body.data.pool._id as string;

    // Customer A cannot join the same pool twice!
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${w.custA.token}`)
      .send({ productId: w.snacksId, quantity: 1, communityId: w.communityId });
    const doubleJoin = await request(app)
      .post('/api/v1/pools/checkout')
      .set('Authorization', `Bearer ${w.custA.token}`)
      .send({
        communityId: w.communityId,
        merchantId: w.merchantId,
        addressId: w.addresses[w.custA.id],
        targetPoolId: poolId,
      });
    expect(doubleJoin.status).toBe(409);

    // Customer B and Customer C simultaneously prepare checkouts for the 1 remaining slot (maxParticipants = 2)
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${w.custB.token}`)
      .send({ productId: w.snacksId, quantity: 1, communityId: w.communityId });
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${w.custC.token}`)
      .send({ productId: w.groceriesId, quantity: 1, communityId: w.communityId });

    const [coB, coC] = await Promise.all([
      request(app)
        .post('/api/v1/pools/checkout')
        .set('Authorization', `Bearer ${w.custB.token}`)
        .send({
          communityId: w.communityId,
          merchantId: w.merchantId,
          addressId: w.addresses[w.custB.id],
          targetPoolId: poolId,
        }),
      request(app)
        .post('/api/v1/pools/checkout')
        .set('Authorization', `Bearer ${w.custC.token}`)
        .send({
          communityId: w.communityId,
          merchantId: w.merchantId,
          addressId: w.addresses[w.custC.id],
          targetPoolId: poolId,
        }),
    ]);
    expect(coB.status).toBe(201);
    expect(coC.status).toBe(201);

    // Simultaneous payment verification race: only 1 of B or C may win the 2nd slot!
    const payIdB = 'pay_race_b_1';
    const payIdC = 'pay_race_c_1';
    const [verB, verC] = await Promise.all([
      request(app)
        .post('/api/v1/payments/verify')
        .set('Authorization', `Bearer ${w.custB.token}`)
        .send({
          razorpayOrderId: coB.body.data.payment.razorpayOrderId,
          razorpayPaymentId: payIdB,
          razorpaySignature: computeRazorpayCheckoutSignature(
            coB.body.data.payment.razorpayOrderId,
            payIdB,
          ),
        }),
      request(app)
        .post('/api/v1/payments/verify')
        .set('Authorization', `Bearer ${w.custC.token}`)
        .send({
          razorpayOrderId: coC.body.data.payment.razorpayOrderId,
          razorpayPaymentId: payIdC,
          razorpaySignature: computeRazorpayCheckoutSignature(
            coC.body.data.payment.razorpayOrderId,
            payIdC,
          ),
        }),
    ]);

    const statuses = [verB.status, verC.status].sort();
    expect(statuses).toEqual([200, 409]);

    const poolAfter = await OrderPoolModel.findById(poolId);
    expect(poolAfter?.participantCount).toBe(2);
    expect(poolAfter?.participantUserIds).toHaveLength(2);
  });

  it('handles duplicate webhooks idempotently, customer cancellation before cutoff, merchant rejection refunds, and pool expiry', async () => {
    const w = await setupWorld();

    // 1. Webhook capture + duplicate webhook idempotency
    await request(app)
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${w.custA.token}`)
      .send({ productId: w.snacksId, quantity: 1, communityId: w.communityId });

    const checkout = await request(app)
      .post('/api/v1/pools/checkout')
      .set('Authorization', `Bearer ${w.custA.token}`)
      .send({
        communityId: w.communityId,
        merchantId: w.merchantId,
        addressId: w.addresses[w.custA.id],
      });
    const rzpOrderId = checkout.body.data.payment.razorpayOrderId as string;
    const orderId = checkout.body.data.order._id as string;
    const poolId = checkout.body.data.pool._id as string;

    const webhookBody = JSON.stringify({
      event: 'payment.captured',
      created_at: 1700000000,
      payload: {
        payment: {
          entity: {
            id: 'pay_webhook_123',
            order_id: rzpOrderId,
            method: 'upi',
          },
        },
      },
    });
    const webhookSig = computeRazorpayWebhookSignature(webhookBody);

    const wh1 = await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', webhookSig)
      .set('x-razorpay-event-id', 'evt_unique_1')
      .send(webhookBody);
    expect(wh1.status).toBe(200);
    expect(wh1.body.data.alreadyProcessed).toBe(false);

    const wh2 = await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', webhookSig)
      .set('x-razorpay-event-id', 'evt_unique_1')
      .send(webhookBody);
    expect(wh2.status).toBe(200);
    expect(wh2.body.data.alreadyProcessed).toBe(true);

    // Pool counted customer A exactly once
    const poolAfterWh = await OrderPoolModel.findById(poolId);
    expect(poolAfterWh?.participantCount).toBe(1);
    expect(poolAfterWh?.confirmedAmountPaise).toBe(7000);

    // 2. Customer A cancels before cutoff -> refund created & pool decremented
    const cancelRes = await request(app)
      .post(`/api/v1/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${w.custA.token}`)
      .send({ reason: 'Changed my mind' });
    expect(cancelRes.status).toBe(200);

    const cancelledOrder = await CustomerOrderModel.findById(orderId);
    expect(cancelledOrder?.status).toBe(CustomerOrderStatus.REFUNDED);

    const refundDoc = await RefundModel.findOne({ customerOrderId: orderId });
    expect(refundDoc?.status).toBe(RefundStatus.PROCESSED);

    // 3. Customer B joins pool, then pool deadline expires -> sweepExpiredPools expires & refunds Customer B
    const resB = await checkoutAndPay({
      token: w.custB.token,
      communityId: w.communityId,
      merchantId: w.merchantId,
      addressId: w.addresses[w.custB.id],
      productId: w.milkId,
      targetPoolId: poolId,
    });
    expect(resB.verify.status).toBe(200);

    await OrderPoolModel.findByIdAndUpdate(poolId, {
      $set: { closesAt: new Date(Date.now() - 1000) },
    });

    const sweep = await sweepExpiredPools();
    expect(sweep.expiredCount).toBe(1);

    const expiredPool = await OrderPoolModel.findById(poolId);
    expect(expiredPool?.status).toBe(PoolStatus.EXPIRED);

    const refundedOrderB = await CustomerOrderModel.findById(resB.verify.body.data.order._id);
    expect(refundedOrderB?.status).toBe(CustomerOrderStatus.REFUNDED);

    // 4. Merchant rejects a new pool -> full refund
    const resC = await checkoutAndPay({
      token: w.custC.token,
      communityId: w.communityId,
      merchantId: w.merchantId,
      addressId: w.addresses[w.custC.id],
      productId: w.groceriesId,
      createNewPool: true,
    });
    const pool2Id = resC.verify.body.data.pool._id as string;

    const rejectRes = await request(app)
      .post(`/api/v1/pools/${pool2Id}/reject`)
      .set('Authorization', `Bearer ${w.merchantToken}`)
      .send({ reason: 'Shop closing early' });
    expect(rejectRes.status).toBe(200);

    const rejectedOrderC = await CustomerOrderModel.findById(resC.verify.body.data.order._id);
    expect(rejectedOrderC?.status).toBe(CustomerOrderStatus.REFUNDED);

    const paymentC = await PaymentModel.findOne({ customerOrderId: rejectedOrderC?._id });
    expect(paymentC?.status).toBe(PaymentStatus.REFUNDED);

    // Suppress unused variable warnings
    expect(ProductModel).toBeDefined();
    expect(MembershipModel).toBeDefined();
    expect(AddressModel).toBeDefined();
  });
});
