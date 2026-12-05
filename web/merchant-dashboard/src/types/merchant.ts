export interface MerchantProfile {
  _id: string;
  name: string;
  description: string;
  categories: string[];
  phone: string;
  email?: string;
  addressLine: string;
  city: string;
  pincode: string;
  serviceRadiusMeters: number;
  minPoolThresholdPaise: number;
  baseDeliveryFeePaise: number;
  pooledDeliveryFeePaise: number;
  maxPoolParticipants: number;
  defaultPoolWindowMinutes: number;
  estimatedPrepMinutes: number;
  verificationStatus: string;
  isDeliveryAvailable: boolean;
  operatingHours: {
    openTime: string;
    closeTime: string;
    isOpenNow: boolean;
  };
}

export interface ProductItem {
  _id: string;
  merchantId: string;
  categoryName: string;
  name: string;
  description: string;
  imageUrl: string;
  unitLabel: string;
  pricePaise: number;
  mrpPaise?: number;
  gstRateBps: number;
  stockQuantity: number;
  isAvailable: boolean;
  isDailyEssential: boolean;
  isFeaturedOffer: boolean;
}

export interface OrderPoolItem {
  _id: string;
  poolCode: string;
  status: string;
  minThresholdPaise: number;
  confirmedAmountPaise: number;
  pendingAmountPaise: number;
  participantCount: number;
  maxParticipants: number;
  deliveryEligible: boolean;
  closesAt: string;
  communityId?: {
    _id: string;
    name: string;
    type: string;
  };
}

export interface PoolDetailResponse {
  pool: OrderPoolItem;
  subOrders: Array<{
    orderId: string;
    orderNumber: string;
    customerName: string;
    customerPhone?: string;
    status: string;
    subtotalPaise: number;
    taxPaise: number;
    deliveryFeePaise: number;
    totalPayablePaise: number;
    deliveryAddressSnapshot?: {
      flatOrRoom: string;
      buildingOrBlock?: string;
      streetLine: string;
    };
    items: Array<{
      _id: string;
      productName: string;
      quantity: number;
      lineTotalPaise: number;
    }>;
  }>;
}

export interface MerchantAnalyticsResponse {
  merchantId: string;
  merchantName: string;
  overview: {
    todaysSalesPaise: number;
    todaysOrders: number;
    totalOrders: number;
    totalRevenuePaise: number;
    averageOrderValuePaise: number;
    activePools: number;
    completedOrders: number;
    pendingOrders: number;
    customerCount: number;
    repeatCustomerCount: number;
  };
  dailyRevenue: Array<{ date: string; revenuePaise: number; orders: number }>;
  popularProducts: Array<{ productId: string; name: string; quantity: number; revenuePaise: number }>;
  peakHours: Array<{ hour: number; label: string; orders: number }>;
}
