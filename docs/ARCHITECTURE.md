# SocietyPool Architecture

**Tagline:** *Together We Order. Together We Save.*

## 1. High-Level System Architecture

SocietyPool is structured as a modular monolith backend paired with three client applications:

1. **Customer Mobile App (`mobile/`)**: Flutter (Material 3, Riverpod, GoRouter, Dio, Socket.IO client, `flutter_secure_storage`).
2. **Merchant Dashboard (`web/merchant-dashboard/`)**: React + Vite + TypeScript + Tailwind CSS + TanStack Query + Zustand + Recharts + Socket.IO client.
3. **Admin & Operations Console (`web/customer-admin/`)**: React + Vite + TypeScript + Tailwind CSS + TanStack Query + Zustand + Recharts.
4. **Backend API (`backend/`)**: Node.js + Express + TypeScript (`strict: true`), MongoDB Atlas / Mongoose, Socket.IO, Razorpay, Zod, Helmet, Pino structured logging.

## 2. Smart Pooling Engine & Concurrency Guarantees

- **Authoritative Server Pricing & Integer Paise**: All monetary values (`subtotalPaise`, `taxPaise`, `deliveryFeePaise`, `minThresholdPaise`, `confirmedAmountPaise`) are stored and computed in integer paise (`100 paise = ₹1`) to eliminate floating-point rounding drift.
- **Unpaid vs Confirmed Contributions**: Creating a `CustomerOrder` (`PENDING_PAYMENT`) only increments `pendingAmountPaise`. `confirmedAmountPaise` and `participantCount` update **only** when Razorpay payment is cryptographically verified (`POST /payments/verify` or `payment.captured` webhook).
- **Atomic Conditional Joins & ACID Transactions**: Joining a pool runs inside a MongoDB multi-document transaction (`runInTransaction`) with an atomic conditional update on `OrderPool`:
  - Same `communityId` and `merchantId`
  - `status` in `OPEN` or `THRESHOLD_REACHED`
  - `closesAt > now`
  - `participantUserIds: { $ne: customerId }` (prevents double-joining)
  - `$expr: { $lt: ['$participantCount', '$maxParticipants'] }` (prevents capacity overflow under simultaneous joins)
  - Plus a partial unique index on `CustomerOrder` (`{ poolId: 1, customerId: 1 }`) for active statuses.
- **Automated Delivery Rebates**: Early pool participants who paid `baseDeliveryFeePaise` before the pool hit its threshold automatically receive `rewardCreditPaise` rebates once the pool transitions to `THRESHOLD_REACHED`.

## 3. Database Collections (MongoDB)

All 17 core collections plus security/auth collections are defined in `backend/src/models/`:
1. `users`
2. `communities` (with `2dsphere` geospatial index)
3. `memberships` (unique `(userId, communityId)`)
4. `addresses`
5. `merchants` (with `2dsphere` index and community service mappings)
6. `products` (with variations and text search index)
7. `categories`
8. `carts` (enforces single-merchant cart rule)
9. `order_pools`
10. `customer_orders`
11. `order_items`
12. `payments` (unique `razorpayOrderId`, webhook idempotency tracking)
13. `deliveries`
14. `notifications`
15. `reviews`
16. `refunds`
17. `support_tickets`
18. `otp_challenges` (HMAC-SHA256 hashed OTPs with TTL index)
19. `audit_logs`
