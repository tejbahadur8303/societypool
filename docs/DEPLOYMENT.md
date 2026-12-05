# Deployment Guide (MongoDB Atlas, Render, Vercel & Mobile)

## 1. MongoDB Atlas
1. Create an M0/M10+ cluster on MongoDB Atlas (Atlas clusters are Replica Sets by default, enabling full ACID multi-document transactions).
2. Whitelist backend outbound IPs and copy the SRV connection string into `MONGODB_URI`.

## 2. Backend API on Render (`backend/`)
- **Root Directory**: `backend`
- **Build Command**: `npm install && npm run build`
- **Start Command**: `npm start`
- **Required Environment Variables**:
  - `NODE_ENV=production`
  - `MONGODB_URI=<atlas-srv-uri>`
  - `JWT_ACCESS_SECRET=<64-char-random-secret>`
  - `JWT_REFRESH_SECRET=<64-char-random-secret>`
  - `OTP_HMAC_SECRET=<64-char-random-secret>`
  - `OTP_PROVIDER=sms` (or `mock` for staging with `ALLOW_DEV_OTP_HINT=false`)
  - `CORS_ORIGINS=https://merchant.societypool.in,https://admin.societypool.in`
  - `RAZORPAY_MODE=live`
  - `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`

## 3. Merchant & Admin Dashboards on Vercel (`web/merchant-dashboard`, `web/customer-admin`)
Deploy each Vite app as a separate Vercel project:
- **Framework Preset**: Vite
- **Build Command**: `npm run build`
- **Output Directory**: `dist`
- **Environment Variables**:
  - `VITE_API_BASE_URL=https://<your-render-api>.onrender.com/api/v1`
  - `VITE_SOCKET_URL=https://<your-render-api>.onrender.com` (Merchant Dashboard)

## 4. Customer Flutter App (`mobile/`)
```bash
cd mobile
flutter pub get
flutter build apk --release --dart-define=API_BASE_URL=https://<your-render-api>.onrender.com/api/v1
```
