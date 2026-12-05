import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Building2, IndianRupee, Layers, Store, Users } from 'lucide-react';
import { apiRequest, formatPaise } from '../lib/api';

interface AdminOverviewResponse {
  metrics: {
    totalCustomers: number;
    totalMerchants: number;
    pendingMerchants: number;
    totalCommunities: number;
    pendingCommunities: number;
    totalPools: number;
    completedOrders: number;
    cancelledOrders: number;
    grossRevenuePaise: number;
    platformCommissionPaise: number;
    commissionBps: number;
  };
  dailySeries: Array<{ date: string; gmvPaise: number; orders: number }>;
}

export function OverviewPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => apiRequest<AdminOverviewResponse>('/admin/overview'),
  });

  if (isLoading || !data) {
    return <div className="h-64 rounded-2xl bg-gray-200 animate-pulse" />;
  }

  const m = data.metrics;
  const cards = [
    {
      label: 'Gross Platform Volume',
      value: formatPaise(m.grossRevenuePaise),
      sub: `Commission: ${formatPaise(m.platformCommissionPaise)} (${(m.commissionBps / 100).toFixed(1)}%)`,
      icon: IndianRupee,
    },
    {
      label: 'Customers',
      value: String(m.totalCustomers),
      sub: `${m.completedOrders} completed • ${m.cancelledOrders} cancelled`,
      icon: Users,
    },
    {
      label: 'Merchants',
      value: String(m.totalMerchants),
      sub: `${m.pendingMerchants} pending verification`,
      icon: Store,
    },
    {
      label: 'Communities',
      value: String(m.totalCommunities),
      sub: `${m.pendingCommunities} pending verification`,
      icon: Building2,
    },
    {
      label: 'Order Pools',
      value: String(m.totalPools),
      sub: 'Total pooled batches',
      icon: Layers,
    },
  ];

  const chartData = data.dailySeries.map((d) => ({
    date: d.date.slice(5),
    gmv: Number((d.gmvPaise / 100).toFixed(2)),
    orders: d.orders,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Platform Overview & Revenue</h2>
        <p className="text-sm text-gray-500">
          Real-time health across societies, hostels, local merchants, and pooled orders
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="bg-white rounded-2xl border border-gray-200 p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-gray-500 uppercase">{card.label}</span>
                <Icon className="w-4 h-4 text-green-800" />
              </div>
              <p className="text-xl font-bold text-gray-900">{card.value}</p>
              <p className="text-xs text-gray-500 mt-1">{card.sub}</p>
            </div>
          );
        })}
      </div>

      <div className="bg-white rounded-2xl border border-gray-200 p-5">
        <h3 className="text-base font-bold text-gray-900 mb-4">Daily GMV Trend (INR)</h3>
        <div className="h-72">
          {chartData.length === 0 ? (
            <p className="text-sm text-gray-400">No transaction series yet.</p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                <XAxis dataKey="date" fontSize={12} />
                <YAxis fontSize={12} />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="gmv"
                  stroke="#14532D"
                  fill="#DCFCE7"
                  strokeWidth={2}
                  name="GMV (₹)"
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
}
