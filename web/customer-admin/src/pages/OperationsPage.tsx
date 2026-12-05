import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, formatPaise } from '../lib/api';

interface UserRow {
  _id: string;
  fullName: string;
  phone: string;
  email?: string;
  role: string;
  segment: string;
  isActive: boolean;
}

interface PoolRow {
  _id: string;
  poolCode: string;
  status: string;
  confirmedAmountPaise: number;
  minThresholdPaise: number;
  participantCount: number;
  merchantId?: { name: string };
  communityId?: { name: string };
}

interface DeliveryRow {
  _id: string;
  status: string;
  merchantId?: { name: string };
  communityId?: { name: string };
  poolId?: { poolCode: string; confirmedAmountPaise: number };
}

export function OperationsPage() {
  const queryClient = useQueryClient();

  const { data: users = [] } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => apiRequest<UserRow[]>('/admin/users'),
  });

  const { data: pools = [] } = useQuery({
    queryKey: ['admin-pools'],
    queryFn: () => apiRequest<PoolRow[]>('/admin/pools'),
  });

  const { data: deliveries = [] } = useQuery({
    queryKey: ['admin-deliveries'],
    queryFn: () => apiRequest<DeliveryRow[]>('/delivery/my-tasks'),
  });

  const toggleUser = useMutation({
    mutationFn: (u: UserRow) =>
      apiRequest(`/admin/users/${u._id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !u.isActive }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin-users'] }),
  });

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Pools, Deliveries & Users</h2>
        <p className="text-sm text-gray-500">Live pool monitoring, delivery dispatch, and user access control</p>
      </div>

      <section className="space-y-3">
        <h3 className="text-lg font-bold text-gray-900">Pool Monitoring ({pools.length})</h3>
        <div
          tabIndex={0}
          role="region"
          aria-label="Pool monitoring table"
          className="table-wrapper bg-white rounded-2xl border border-gray-200"
        >
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-600">
              <tr>
                <th className="py-3 px-4">Pool</th>
                <th className="py-3 px-4">Community</th>
                <th className="py-3 px-4">Merchant</th>
                <th className="py-3 px-4">Confirmed / Target</th>
                <th className="py-3 px-4">Neighbours</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {pools.map((p) => (
                <tr key={p._id}>
                  <th className="py-3 px-4 font-bold">{p.poolCode}</th>
                  <td className="py-3 px-4">{p.communityId?.name}</td>
                  <td className="py-3 px-4">{p.merchantId?.name}</td>
                  <td className="py-3 px-4">
                    {formatPaise(p.confirmedAmountPaise)} / {formatPaise(p.minThresholdPaise)}
                  </td>
                  <td className="py-3 px-4">{p.participantCount}</td>
                  <td className="py-3 px-4 font-semibold">{p.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-lg font-bold text-gray-900">Delivery Tasks ({deliveries.length})</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {deliveries.length === 0 ? (
            <p className="text-sm text-gray-500">No active delivery tasks.</p>
          ) : (
            deliveries.map((d) => (
              <div key={d._id} className="bg-white rounded-xl border border-gray-200 p-4">
                <div className="flex justify-between">
                  <span className="font-bold text-gray-900">{d.poolId?.poolCode}</span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-green-100 text-green-900">
                    {d.status}
                  </span>
                </div>
                <p className="text-xs text-gray-600 mt-1">
                  {d.merchantId?.name} → {d.communityId?.name}
                </p>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-lg font-bold text-gray-900">User Directory ({users.length})</h3>
        <div
          tabIndex={0}
          role="region"
          aria-label="User directory table"
          className="table-wrapper bg-white rounded-2xl border border-gray-200"
        >
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-600">
              <tr>
                <th className="py-3 px-4">Name</th>
                <th className="py-3 px-4">Phone</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Segment</th>
                <th className="py-3 px-4 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {users.map((u) => (
                <tr key={u._id}>
                  <th className="py-3 px-4 font-semibold">{u.fullName}</th>
                  <td className="py-3 px-4">{u.phone}</td>
                  <td className="py-3 px-4">{u.role}</td>
                  <td className="py-3 px-4 text-gray-500">{u.segment}</td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => toggleUser.mutate(u)}
                      className={`px-3 py-1 rounded-full text-xs font-semibold ${
                        u.isActive ? 'bg-green-100 text-green-900' : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {u.isActive ? 'Active' : 'Suspended'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
