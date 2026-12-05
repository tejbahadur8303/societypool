# SocietyPool

**Together We Order. Together We Save.**

SocietyPool is a neighbourhood-based group ordering platform that enables residents of apartment societies, college hostels, and PGs to combine orders from nearby local merchants, unlock free or discounted delivery once a pool threshold is reached, pay individually, and track deliveries together in real time.

## Repository Structure

```text
societypool/
├── backend/                 # Node.js + Express + TypeScript + MongoDB + Socket.IO API
├── mobile/                  # Flutter Customer App (Material 3, Riverpod, GoRouter, Dio)
├── web/
│   ├── merchant-dashboard/  # React + Vite + TypeScript + Tailwind Merchant Portal
│   └── customer-admin/      # React + Vite + TypeScript + Tailwind Admin & Ops Console
├── docs/                    # Architecture, API, Payment & Deployment documentation
├── .gitignore
└── README.md
```

## Quick Start

See `docs/DEPLOYMENT.md` and each app's configuration for full instructions.

### 1. Backend API
```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

### 2. Seed Demo Data (Optional for Local Exploration)
```bash
cd backend
npm run seed
```

### 3. Merchant Dashboard
```bash
cd web/merchant-dashboard
cp .env.example .env
npm install
npm run dev
```

### 4. Admin Dashboard
```bash
cd web/customer-admin
cp .env.example .env
npm install
npm run dev
```

### 5. Flutter Mobile App
```bash
cd mobile
flutter pub get
flutter run --dart-define=API_BASE_URL=http://localhost:4000/api/v1
```
