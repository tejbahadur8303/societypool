import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { IndianRupee, Layers, PackageCheck, Users } from 'lucide-react';
import { apiRequest, formatPaise } from '../lib/api';
import type { MerchantAnalyticsResponse } from '../types/merchant';

export function OverviewPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['merchant-analytics'],
    queryFn: () => apiRequest<MerchantAnalyticsResponse>('/analytics/merchant'),
  });

  if (isLoading) {
    return <div className="animate-pulse h-64 rounded-2xl bg-gray-200" />;
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl bg-amber-50 border border-amber-200 p-6 text-sm text-amber-900">
        {error instanceof Error
          ? error.message
          : 'Complete your shop profile in Shop Settings to unlock analytics.'}
      </div>
    );
  }

  const { overview } = data;
  const kpis = [
    {
      label: "Today's Sales",
      value: formatPaise(overview.todaysSalesPaise),
      sub: `${overview.todaysOrders} orders today`,
      icon: IndianRupee,
    },
    {
      label: 'Active Pools',
      value: String(overview.activePools),
      sub: `${overview.pendingOrders} pending sub-orders`,
      icon: Layers,
    },
    {
      label: 'Total Orders',
      value: String(overview.totalOrders),
      sub: `${overview.completedOrders} delivered`,
      icon: PackageCheck,
    },
    {
      label: 'Avg Order Value',
      value: formatPaise(overview.averageOrderValuePaise),
      sub: `${overview.customerCount} customers (${overview.repeatCustomerCount} repeat)`,
      icon: Users,
    },
  ];

  const revenueData = data.dailyRevenue.map((d) => ({
    date: d.date.slice(5),
    revenueRupees: Number((d.revenuePaise / 100).toFixed(2)),
    orders: d.orders,
  }));

  const popularData = data.popularProducts.map((p) => ({
    name: p.name.length > 16 ? `${p.name.slice(0, 16)}…` : p.name,
    quantity: p.quantity,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">{data.merchantName}</h2>
        <p className="text-sm text-gray-500">Live neighbourhood order pooling performance</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="bg-white rounded-2xl border border-gray-200 p-5 flex items-start justify-between"
            >
              <div>
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  {kpi.label}
                </p>
                <p className="text-2xl font-bold text-gray-900 mt-1">{kpi.value}</p>
                <p className="text-xs text-green-800 font-medium mt-1">{kpi.sub}</p>
              </div>
              <div className="p-2.5 rounded-xl bg-green-50 text-green-900">
                <Icon className="w-5 h-5" />
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-gray-200 p-5">
          <h3 className="text-base font-bold text-gray-900 mb-4">Daily Revenue (INR)</h3>
          <div className="h-64">
            {revenueData.length === 0 ? (
              <p className="text-sm text-gray-400">Revenue chart populates as pooled orders complete.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={revenueData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                  <XAxis dataKey="date" fontSize={12} />
                  <YAxis fontSize={12} />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="revenueRupees"
                    stroke="#14532D"
                    strokeWidth={2.5}
                    name="Revenue (₹)"
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-5">
          <h3 className="text-base font-bold text-gray-900 mb-4">Popular Products & Peak Demand</h3>
          <div className="h-64">
            {popularData.length === 0 ? (
              <p className="text-sm text-gray-400">Product chart populates once items are ordered.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={popularData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                  <XAxis dataKey="name" fontSize={11} />
                  <YAxis fontSize={12} />
                  <Tooltip />
                  <Bar dataKey="quantity" fill="#166534" radius={[6, 6, 0, 0]} name="Units Sold" />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {data.peakHours.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-200 p-5">
          <h3 className="text-base font-bold text-gray-900 mb-4">Peak Ordering Hours</h3>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.peakHours}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                <XAxis dataKey="label" fontSize={12} />
                <YAxis fontSize={12} />
                <Tooltip />
                <Bar dataKey="orders" fill="#10B981" radius={[6, 6, 0, 0]} name="Orders" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
