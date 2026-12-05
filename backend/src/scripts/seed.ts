/**
 * Development & Demo Seed Script (Clearly labeled demo data for local exploration).
 * Populates verified communities, merchants, categories, products, sample pools, and multi-role accounts.
 */
import bcrypt from 'bcryptjs';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { logger } from '../config/logger.js';
import {
  AddressModel,
  CategoryModel,
  CommunityModel,
  MembershipModel,
  MerchantModel,
  OrderPoolModel,
  ProductModel,
  UserModel,
} from '../models/index.js';
import {
  CommunityType,
  MembershipStatus,
  MerchantCategory,
  PoolStatus,
  UserRole,
  UserSegment,
  VerificationStatus,
} from '../types/enums.js';

async function seed() {
  await connectDatabase();
  logger.info('Seeding SocietyPool demo database...');

  const passwordHash = await bcrypt.hash('SocietyPool@123', 12);

  // 1. Communities
  const communitySpecs = [
    {
      name: 'Prestige Shantiniketan',
      slug: 'prestige-shantiniketan',
      type: CommunityType.APARTMENT_SOCIETY,
      code: 'CM-PSN01',
      addressLine: 'Whitefield Main Rd, Hoodi',
      landmark: 'Near ITPL Gate 2',
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560048',
      location: { type: 'Point' as const, coordinates: [77.7276, 12.9897] as [number, number] },
      requiresGateVerification: false,
      verificationStatus: VerificationStatus.VERIFIED,
      memberCount: 3,
      isActive: true,
    },
    {
      name: 'IITB Hostel 14 & Tansa PG',
      slug: 'iitb-hostel-14',
      type: CommunityType.HOSTEL,
      code: 'CM-H1402',
      addressLine: 'Powai Campus',
      landmark: 'Main Gate',
      city: 'Mumbai',
      state: 'Maharashtra',
      pincode: '400076',
      location: { type: 'Point' as const, coordinates: [72.9133, 19.1334] as [number, number] },
      requiresGateVerification: false,
      verificationStatus: VerificationStatus.VERIFIED,
      memberCount: 1,
      isActive: true,
    },
    {
      name: 'Greenview Student PG',
      slug: 'greenview-student-pg',
      type: CommunityType.PG,
      code: 'CM-GVPG3',
      addressLine: 'Koramangala 4th Block',
      landmark: 'Behind BDA Complex',
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560034',
      location: { type: 'Point' as const, coordinates: [77.6245, 12.9352] as [number, number] },
      requiresGateVerification: false,
      verificationStatus: VerificationStatus.VERIFIED,
      memberCount: 0,
      isActive: true,
    },
  ];

  const communities = [];
  for (const spec of communitySpecs) {
    const doc = await CommunityModel.findOneAndUpdate(
      { slug: spec.slug },
      { $set: spec },
      { upsert: true, new: true },
    );
    communities.push(doc);
  }
  const primaryCommunity = communities[0];

  // 2. Demo Multi-Role Users
  const adminUser = await UserModel.findOneAndUpdate(
    { phone: '+919900000001' },
    {
      $set: {
        phone: '+919900000001',
        email: 'admin@societypool.in',
        passwordHash,
        fullName: 'Aarav Mehta (Admin)',
        role: UserRole.ADMIN,
        segment: UserSegment.PLATFORM_ADMIN,
        isPhoneVerified: true,
        isActive: true,
      },
    },
    { upsert: true, new: true },
  );

  const merchantOwner = await UserModel.findOneAndUpdate(
    { phone: '+919900000002' },
    {
      $set: {
        phone: '+919900000002',
        email: 'merchant@societypool.in',
        passwordHash,
        fullName: 'Ramesh Kirana Store Owner',
        role: UserRole.MERCHANT,
        segment: UserSegment.MERCHANT_OWNER,
        isPhoneVerified: true,
        isActive: true,
      },
    },
    { upsert: true, new: true },
  );

  const deliveryUser = await UserModel.findOneAndUpdate(
    { phone: '+919900000003' },
    {
      $set: {
        phone: '+919900000003',
        email: 'delivery@societypool.in',
        passwordHash,
        fullName: 'Vikram Delivery Partner',
        role: UserRole.DELIVERY_PARTNER,
        segment: UserSegment.DELIVERY_PARTNER,
        isPhoneVerified: true,
        isActive: true,
      },
    },
    { upsert: true, new: true },
  );

  const customerA = await UserModel.findOneAndUpdate(
    { phone: '+919876543210' },
    {
      $set: {
        phone: '+919876543210',
        email: 'ananya@societypool.in',
        passwordHash,
        fullName: 'Ananya Sharma',
        role: UserRole.CUSTOMER,
        segment: UserSegment.SOCIETY_RESIDENT,
        activeCommunityId: primaryCommunity._id,
        isPhoneVerified: true,
        isActive: true,
      },
    },
    { upsert: true, new: true },
  );

  const customerB = await UserModel.findOneAndUpdate(
    { phone: '+919876543211' },
    {
      $set: {
        phone: '+919876543211',
        email: 'rohan@societypool.in',
        passwordHash,
        fullName: 'Rohan Kulkarni',
        role: UserRole.CUSTOMER,
        segment: UserSegment.SOCIETY_RESIDENT,
        activeCommunityId: primaryCommunity._id,
        isPhoneVerified: true,
        isActive: true,
      },
    },
    { upsert: true, new: true },
  );

  for (const [idx, cust] of [customerA, customerB].entries()) {
    await MembershipModel.findOneAndUpdate(
      { userId: cust._id, communityId: primaryCommunity._id },
      {
        $set: {
          unitNumber: idx === 0 ? 'B-404' : 'C-902',
          blockOrWing: idx === 0 ? 'Tower B' : 'Tower C',
          residentType: 'RESIDENT',
          status: MembershipStatus.APPROVED,
          verifiedBy: adminUser._id,
          verifiedAt: new Date(),
        },
      },
      { upsert: true, new: true },
    );

    const addr = await AddressModel.findOneAndUpdate(
      { userId: cust._id, label: 'Home' },
      {
        $set: {
          userId: cust._id,
          communityId: primaryCommunity._id,
          label: 'Home',
          recipientName: cust.fullName,
          phone: cust.phone,
          flatOrRoom: idx === 0 ? 'B-404' : 'C-902',
          buildingOrBlock: idx === 0 ? 'Tower B' : 'Tower C',
          streetLine: primaryCommunity.addressLine,
          city: primaryCommunity.city,
          pincode: primaryCommunity.pincode,
          isDefault: true,
        },
      },
      { upsert: true, new: true },
    );
    cust.defaultAddressId = addr._id;
    await cust.save();
  }

  // 3. Global Categories
  const globalCats = [
    { name: 'Grocery', slug: 'grocery', iconName: 'shopping_basket', sortOrder: 1 },
    { name: 'Dairy', slug: 'dairy', iconName: 'local_drink', sortOrder: 2 },
    { name: 'Fruits & Veg', slug: 'fruits-veg', iconName: 'eco', sortOrder: 3 },
    { name: 'Bakery', slug: 'bakery', iconName: 'bakery_dining', sortOrder: 4 },
    { name: 'Snacks', slug: 'snacks', iconName: 'cookie', sortOrder: 5 },
    { name: 'Food & Beverages', slug: 'food-beverages', iconName: 'restaurant', sortOrder: 6 },
    { name: 'Medical Essentials', slug: 'medical-essentials', iconName: 'medical_services', sortOrder: 7 },
  ];
  for (const cat of globalCats) {
    await CategoryModel.findOneAndUpdate(
      { merchantId: null, slug: cat.slug },
      { $set: cat },
      { upsert: true },
    );
  }

  // 4. Merchants
  const freshMart = await MerchantModel.findOneAndUpdate(
    { slug: 'freshbasket-kirana-hoodi' },
    {
      $set: {
        ownerUserId: merchantOwner._id,
        name: 'FreshBasket Kirana & Dairy',
        slug: 'freshbasket-kirana-hoodi',
        description: 'Daily farm milk, organic vegetables, staples & pantry essentials for nearby societies.',
        categories: [
          MerchantCategory.GROCERY,
          MerchantCategory.DAIRY,
          MerchantCategory.FRUITS_VEGETABLES,
          MerchantCategory.SNACKS,
        ],
        phone: '+919900000002',
        email: 'freshbasket@societypool.in',
        addressLine: 'Shop 12, Hoodi Circle, Whitefield',
        city: 'Bengaluru',
        pincode: '560048',
        location: { type: 'Point', coordinates: [77.724, 12.991] },
        serviceRadiusMeters: 4000,
        servedCommunityIds: communities.map((c) => c._id),
        operatingHours: { openTime: '06:30', closeTime: '22:30', isOpenNow: true },
        minPoolThresholdPaise: 20000, // ₹200
        baseDeliveryFeePaise: 3000, // ₹30
        pooledDeliveryFeePaise: 0, // Free when pooled!
        maxPoolParticipants: 20,
        defaultPoolWindowMinutes: 30,
        estimatedPrepMinutes: 15,
        verificationStatus: VerificationStatus.VERIFIED,
        isDeliveryAvailable: true,
        isActive: true,
        ratingAvg: 4.8,
        ratingCount: 124,
      },
    },
    { upsert: true, new: true },
  );

  // 5. Products
  const products = [
    {
      merchantId: freshMart._id,
      categoryName: 'Dairy',
      name: 'Nandini GoodLife Toned Milk',
      slug: 'nandini-toned-milk',
      description: 'Farm-fresh pasteurized toned milk ideal for morning tea & coffee.',
      imageUrl: 'https://images.unsplash.com/photo-1563636619-e9143da7973b?w=400',
      unitLabel: '500 ml',
      pricePaise: 3000, // ₹30
      mrpPaise: 3200,
      gstRateBps: 0,
      stockQuantity: 120,
      isAvailable: true,
      isDailyEssential: true,
      isFeaturedOffer: false,
      variations: [
        { variationId: '500ml', label: '500 ml', pricePaise: 3000, stockQuantity: 120, isAvailable: true },
        { variationId: '1l', label: '1 Litre', pricePaise: 5800, stockQuantity: 80, isAvailable: true },
      ],
      tags: ['milk', 'dairy', 'morning'],
    },
    {
      merchantId: freshMart._id,
      categoryName: 'Snacks',
      name: 'Masala Makhana & Roasted Mix',
      slug: 'masala-makhana-mix',
      description: 'Crunchy fox nuts roasted in ghee with rock salt and mild spices.',
      imageUrl: 'https://images.unsplash.com/photo-1599490659213-e2b9527bd087?w=400',
      unitLabel: '100 g',
      pricePaise: 7000, // ₹70
      mrpPaise: 8500,
      gstRateBps: 500,
      stockQuantity: 60,
      isAvailable: true,
      isDailyEssential: false,
      isFeaturedOffer: true,
      variations: [],
      tags: ['snacks', 'healthy', 'evening'],
    },
    {
      merchantId: freshMart._id,
      categoryName: 'Grocery',
      name: 'Aashirvaad Whole Wheat Atta',
      slug: 'aashirvaad-atta-5kg',
      description: '100% MP Sharbati whole wheat chakki atta for soft rotis.',
      imageUrl: 'https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400',
      unitLabel: '2 kg',
      pricePaise: 15000, // ₹150
      mrpPaise: 17500,
      gstRateBps: 0,
      stockQuantity: 45,
      isAvailable: true,
      isDailyEssential: true,
      isFeaturedOffer: true,
      variations: [
        { variationId: '2kg', label: '2 kg', pricePaise: 15000, stockQuantity: 45, isAvailable: true },
        { variationId: '5kg', label: '5 kg', pricePaise: 34000, stockQuantity: 30, isAvailable: true },
      ],
      tags: ['atta', 'grocery', 'staples'],
    },
    {
      merchantId: freshMart._id,
      categoryName: 'Fruits & Veg',
      name: 'Fresh Red Tomatoes (Local Farm)',
      slug: 'fresh-red-tomatoes',
      description: 'Hand-picked firm red tomatoes delivered directly from Kolar farms.',
      imageUrl: 'https://images.unsplash.com/photo-1546094096-0df4bcaaa337?w=400',
      unitLabel: '1 kg',
      pricePaise: 4500,
      mrpPaise: 5500,
      gstRateBps: 0,
      stockQuantity: 90,
      isAvailable: true,
      isDailyEssential: true,
      isFeaturedOffer: false,
      variations: [],
      tags: ['vegetables', 'tomato', 'fresh'],
    },
    {
      merchantId: freshMart._id,
      categoryName: 'Bakery',
      name: 'Artisan Multigrain Bread Loaf',
      slug: 'multigrain-bread-loaf',
      description: 'Freshly baked soft multigrain bread with flax and sunflower seeds.',
      imageUrl: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=400',
      unitLabel: '400 g',
      pricePaise: 5500,
      mrpPaise: 6000,
      gstRateBps: 500,
      stockQuantity: 40,
      isAvailable: true,
      isDailyEssential: true,
      isFeaturedOffer: false,
      variations: [],
      tags: ['bread', 'bakery', 'breakfast'],
    },
  ];

  for (const prod of products) {
    await ProductModel.findOneAndUpdate(
      { merchantId: freshMart._id, slug: prod.slug },
      { $set: prod },
      { upsert: true },
    );
  }

  // 6. Active Demo Open Pool for immediate exploration
  const now = new Date();
  await OrderPoolModel.findOneAndUpdate(
    { poolCode: 'SP-DEMO01' },
    {
      $set: {
        poolCode: 'SP-DEMO01',
        communityId: primaryCommunity._id,
        merchantId: freshMart._id,
        creatorUserId: customerB._id,
        status: PoolStatus.OPEN,
        minThresholdPaise: 20000,
        confirmedAmountPaise: 9000, // ₹90 confirmed so ₹110 left to unlock free delivery
        pendingAmountPaise: 0,
        participantCount: 1,
        participantUserIds: [customerB._id],
        maxParticipants: 20,
        baseDeliveryFeePaise: 3000,
        pooledDeliveryFeePaise: 0,
        deliveryEligible: false,
        openedAt: now,
        closesAt: new Date(now.getTime() + 45 * 60 * 1000),
        paymentCutoffAt: new Date(now.getTime() + 43 * 60 * 1000),
      },
    },
    { upsert: true },
  );

  logger.info(
    {
      adminEmail: adminUser.email,
      merchantEmail: merchantOwner.email,
      deliveryEmail: deliveryUser.email,
      customerPhone: customerA.phone,
      community: primaryCommunity.name,
      merchant: freshMart.name,
    },
    'SocietyPool demo seed completed (demo password: SocietyPool@123)',
  );

  await disconnectDatabase();
}

seed().catch((err) => {
  logger.error({ err }, 'Seed failed');
  process.exit(1);
});
