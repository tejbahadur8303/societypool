# SocietyPool API Reference

Base URL: `/api/v1`

## Authentication (`/auth`)
- `POST /auth/otp/request` — Dispatch 6-digit OTP (`MockOtpProvider` in dev, SMS gateway in prod).
- `POST /auth/otp/verify` — Verify OTP, authenticate/register customer, issue JWT access + refresh tokens.
- `POST /auth/register` — Register with phone/email + password (bcrypt cost 12).
- `POST /auth/login` — Authenticate with phone/email + password.
- `POST /auth/refresh` — Rotate refresh token (with reuse detection).
- `POST /auth/logout` — Revoke active refresh token.
- `GET /auth/me` — Fetch user profile, active community, memberships, and addresses.

## Communities & Addresses (`/communities`, `/addresses`, `/users`)
- `GET /communities` — Search verified societies, hostels, and PGs.
- `POST /communities` — Request listing a new community.
- `POST /communities/:communityId/join` — Join community with flat/room verification.
- `POST /communities/:communityId/activate` — Switch active community.
- `GET/POST/PATCH/DELETE /addresses` — Manage saved delivery addresses.

## Merchants, Categories, Products & Cart (`/merchants`, `/categories`, `/products`, `/cart`)
- `GET /merchants` — Browse verified shops serving a community, filterable by category/search.
- `POST /merchants` / `PATCH /merchants/:id` — Register & manage merchant shop settings.
- `GET /products` / `POST /products` / `PATCH /products/:id` / `DELETE /products/:id` — Product & variation catalog.
- `GET /cart` / `POST /cart/items` / `DELETE /cart/items/:productId` — Server-calculated cart summary and pool eligibility.

## Smart Pooling & Orders (`/pools`, `/orders`)
- `GET /pools` & `GET /pools/compatible` — List active community pools.
- `GET /pools/:poolId` — Pool details + separated customer sub-orders + delivery state.
- `POST /pools/checkout` — Run Smart Pooling Engine & create Razorpay checkout order.
- `POST /pools/:poolId/{accept|reject|preparing|ready|handover|complete}` — Merchant lifecycle transitions.
- `GET /orders/my` / `GET /orders/:orderId` / `POST /orders/:orderId/cancel` — Customer order history, tracking, and leave-before-cutoff cancellation.

## Payments, Delivery, Analytics, Notifications & Admin
- `POST /payments/verify` — Server-side Razorpay checkout HMAC-SHA256 verification.
- `POST /payments/failure` — Record payment failure without inflating pool totals.
- `POST /payments/webhook` — Raw-body HMAC webhook handler (`payment.captured`, `payment.failed`, `refund.processed`).
- `POST /payments/refunds` & `GET /payments/history`
- `GET /delivery/available` / `POST /delivery/:id/claim` / `PATCH /delivery/:id/status`
- `GET /analytics/merchant` — Daily revenue, popular products, peak hours, repeat customers.
- `GET /notifications` / `PATCH /notifications/:id/read` / `POST /notifications/read-all`
- `GET/PATCH/POST /admin/*` — Overview metrics, user/merchant/community verification, pools, payments, refunds, support tickets, platform settings.

## Socket.IO Events
- Client emits: `join:pool`, `leave:pool`, `join:community`, `join:merchant`
- Server emits: `pool:updated`, `pool:community_update`, `pool:merchant_update`, `order:updated`, `notification:new`
