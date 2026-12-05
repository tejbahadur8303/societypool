import crypto from 'node:crypto';
import Razorpay from 'razorpay';
import { env } from '../../config/env.js';

export interface GatewayOrderResult {
  razorpayOrderId: string;
  amountPaise: number;
  currency: 'INR';
  receipt: string;
  mode: 'mock' | 'live';
}

export interface GatewayRefundResult {
  razorpayRefundId: string;
  amountPaise: number;
  status: 'processed' | 'pending';
}

export interface PaymentGateway {
  createOrder(params: {
    amountPaise: number;
    receipt: string;
    notes?: Record<string, string>;
  }): Promise<GatewayOrderResult>;
  verifyCheckoutSignature(params: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }): boolean;
  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean;
  createRefund(params: {
    razorpayPaymentId: string;
    amountPaise: number;
    notes?: Record<string, string>;
  }): Promise<GatewayRefundResult>;
}

function timingSafeHexEquals(expected: string, actual: string): boolean {
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(actual, 'utf8');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function computeRazorpayCheckoutSignature(
  razorpayOrderId: string,
  razorpayPaymentId: string,
  secret = env.RAZORPAY_KEY_SECRET,
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');
}

export function computeRazorpayWebhookSignature(
  rawBody: Buffer | string,
  secret = env.RAZORPAY_WEBHOOK_SECRET,
): string {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

export class RazorpayPaymentGateway implements PaymentGateway {
  private client: Razorpay | null = null;

  constructor() {
    if (env.RAZORPAY_MODE === 'live') {
      this.client = new Razorpay({
        key_id: env.RAZORPAY_KEY_ID,
        key_secret: env.RAZORPAY_KEY_SECRET,
      });
    }
  }

  async createOrder(params: {
    amountPaise: number;
    receipt: string;
    notes?: Record<string, string>;
  }): Promise<GatewayOrderResult> {
    if (this.client && env.RAZORPAY_MODE === 'live') {
      const order = await this.client.orders.create({
        amount: params.amountPaise,
        currency: 'INR',
        receipt: params.receipt,
        notes: params.notes,
      });
      return {
        razorpayOrderId: order.id,
        amountPaise: Number(order.amount),
        currency: 'INR',
        receipt: params.receipt,
        mode: 'live',
      };
    }

    // Deterministic, test-safe mock Razorpay order (signatures are STILL strictly verified with HMAC-SHA256)
    return {
      razorpayOrderId: `order_${crypto.randomBytes(8).toString('hex')}`,
      amountPaise: params.amountPaise,
      currency: 'INR',
      receipt: params.receipt,
      mode: 'mock',
    };
  }

  verifyCheckoutSignature(params: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }): boolean {
    const expected = computeRazorpayCheckoutSignature(
      params.razorpayOrderId,
      params.razorpayPaymentId,
    );
    return timingSafeHexEquals(expected, params.razorpaySignature);
  }

  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean {
    if (!signatureHeader) return false;
    const expected = computeRazorpayWebhookSignature(rawBody);
    return timingSafeHexEquals(expected, signatureHeader);
  }

  async createRefund(params: {
    razorpayPaymentId: string;
    amountPaise: number;
    notes?: Record<string, string>;
  }): Promise<GatewayRefundResult> {
    if (this.client && env.RAZORPAY_MODE === 'live') {
      const refund = await this.client.payments.refund(params.razorpayPaymentId, {
        amount: params.amountPaise,
        notes: params.notes,
      });
      return {
        razorpayRefundId: refund.id,
        amountPaise: Number(refund.amount ?? params.amountPaise),
        status: refund.status === 'processed' ? 'processed' : 'pending',
      };
    }

    return {
      razorpayRefundId: `rfnd_${crypto.randomBytes(8).toString('hex')}`,
      amountPaise: params.amountPaise,
      status: 'processed',
    };
  }
}

export const paymentGateway = new RazorpayPaymentGateway();
