# Payments, Refunds & Merchant Settlement Assumptions

## 1. Individual Customer Payment Flow (MVP)
1. Each participating neighbour maintains their own cart and checks out independently via `POST /api/v1/pools/checkout`.
2. The backend computes `subtotalPaise`, `taxPaise`, and `deliveryFeePaise` from authoritative database records. Frontend-submitted prices are never accepted.
3. A Razorpay Order (`INR`, integer paise) is created and linked to a `Payment` record (`CREATED`) and `CustomerOrder` (`PENDING_PAYMENT`).
4. On payment completion, the backend verifies `HMAC-SHA256(razorpay_order_id + "|" + razorpay_payment_id, RAZORPAY_KEY_SECRET)` using `crypto.timingSafeEqual` (both on `/payments/verify` and on `/payments/webhook`).
5. **Only `CAPTURED` payments count toward `OrderPool.confirmedAmountPaise` and `participantCount`.** Failed or unpaid attempts never trigger threshold unlocks.

## 2. Webhook Security & Idempotency
- `express.json({ verify })` preserves the exact raw request `Buffer` for `X-Razorpay-Signature` HMAC validation.
- Every processed `X-Razorpay-Event-Id` is persisted in `Payment.processedWebhookEventIds` so duplicate webhook deliveries are safely acknowledged as no-ops.

## 3. Delivery Fee Rebates & Automatic Refunds
- **Threshold Reached After Early Join**: Customers who joined before threshold paid `baseDeliveryFeePaise` as a delivery deposit. Once the pool hits `minThresholdPaise`, the excess `(baseDeliveryFeePaise - pooledDeliveryFeePaise)` is credited to `User.rewardCreditPaise`.
- **Pool Expired / Merchant Rejected / Pre-Cutoff Cancellation**: Full refunds are automatically triggered via `initiateOrderRefund()` and recorded in the `refunds` collection.

## 4. Merchant Settlement & Payout Assumptions
- SocietyPool collects individual customer payments into the platform's Razorpay nodal/escrow account.
- Once an `OrderPool` transitions to `COMPLETED` (all deliveries confirmed), net merchant payable = `sum(order.subtotalPaise + order.taxPaise) - platformCommissionPaise` (`PLATFORM_COMMISSION_BPS`, default 500 bps = 5%).
- Settlements to merchant bank accounts are assumed to run on a **T+1 batch schedule** via Razorpay Route / Payouts after the completion window closes with no open disputes.
