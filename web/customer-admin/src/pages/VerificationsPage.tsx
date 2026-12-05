import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../lib/api';

interface MerchantRow {
  _id: string;
  name: string;
  city: string;
  categories: string[];
  verificationStatus: string;
  ownerUserId?: { fullName: string; phone: string };
}

interface CommunityRow {
  _id: string;
  name: string;
  type: string;
  city: string;
  pincode: string;
  verificationStatus: string;
  memberCount: number;
}

interface MembershipRow {
  _id: string;
  unitNumber: string;
  blockOrWing?: string;
  userId?: { fullName: string; phone: string; segment: string };
  communityId?: { name: string; type: string };
}

export function VerificationsPage() {
  const queryClient = useQueryClient();

  const { data: merchants = [] } = useQuery({
    queryKey: ['admin-merchants'],
    queryFn: () => apiRequest<MerchantRow[]>('/admin/merchants'),
  });

  const { data: communities = [] } = useQuery({
    queryKey: ['admin-communities'],
    queryFn: () => apiRequest<CommunityRow[]>('/admin/communities'),
  });

  const { data: pendingMemberships = [] } = useQuery({
    queryKey: ['admin-pending-memberships'],
    queryFn: () => apiRequest<MembershipRow[]>('/admin/memberships/pending'),
  });

  const verifyMerchant = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiRequest(`/admin/merchants/${id}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin-merchants'] }),
  });

  const verifyCommunity = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiRequest(`/admin/communities/${id}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin-communities'] }),
  });

  const decideMembership = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiRequest(`/admin/memberships/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin-pending-memberships'] }),
  });

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Verifications & Onboarding</h2>
        <p className="text-sm text-gray-500">
          Approve local merchants, residential communities, and gated resident memberships
        </p>
      </div>

      <section className="space-y-3">
        <h3 className="text-lg font-bold text-gray-900">Merchants ({merchants.length})</h3>
        <div
          tabIndex={0}
          role="region"
          aria-label="Merchants verification table"
          className="table-wrapper bg-white rounded-2xl border border-gray-200"
        >
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-600">
              <tr>
                <th className="py-3 px-4">Shop Name</th>
                <th className="py-3 px-4">Owner</th>
                <th className="py-3 px-4">City</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {merchants.map((m) => (
                <tr key={m._id}>
                  <th className="py-3 px-4 font-semibold text-gray-900">{m.name}</th>
                  <td className="py-3 px-4 text-gray-600">
                    {m.ownerUserId?.fullName} ({m.ownerUserId?.phone})
                  </td>
                  <td className="py-3 px-4 text-gray-600">{m.city}</td>
                  <td className="py-3 px-4 font-semibold">{m.verificationStatus}</td>
                  <td className="py-3 px-4 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => verifyMerchant.mutate({ id: m._id, status: 'VERIFIED' })}
                      className="px-3 py-1 rounded-lg bg-green-900 text-white text-xs font-semibold"
                    >
                      Verify
                    </button>
                    <button
                      type="button"
                      onClick={() => verifyMerchant.mutate({ id: m._id, status: 'SUSPENDED' })}
                      className="px-3 py-1 rounded-lg bg-red-50 text-red-700 text-xs font-semibold"
                    >
                      Suspend
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-lg font-bold text-gray-900">Communities ({communities.length})</h3>
        <div
          tabIndex={0}
          role="region"
          aria-label="Communities verification table"
          className="table-wrapper bg-white rounded-2xl border border-gray-200"
        >
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-600">
              <tr>
                <th className="py-3 px-4">Community</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Location</th>
                <th className="py-3 px-4">Members</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {communities.map((c) => (
                <tr key={c._id}>
                  <th className="py-3 px-4 font-semibold text-gray-900">{c.name}</th>
                  <td className="py-3 px-4 text-gray-600">{c.type}</td>
                  <td className="py-3 px-4 text-gray-600">
                    {c.city} - {c.pincode}
                  </td>
                  <td className="py-3 px-4">{c.memberCount}</td>
                  <td className="py-3 px-4 font-semibold">{c.verificationStatus}</td>
                  <td className="py-3 px-4 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => verifyCommunity.mutate({ id: c._id, status: 'VERIFIED' })}
                      className="px-3 py-1 rounded-lg bg-green-900 text-white text-xs font-semibold"
                    >
                      Verify
                    </button>
                    <button
                      type="button"
                      onClick={() => verifyCommunity.mutate({ id: c._id, status: 'REJECTED' })}
                      className="px-3 py-1 rounded-lg bg-red-50 text-red-700 text-xs font-semibold"
                    >
                      Reject
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {pendingMemberships.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-lg font-bold text-gray-900">
            Pending Resident Verifications ({pendingMemberships.length})
          </h3>
          <div className="grid gap-3">
            {pendingMemberships.map((mem) => (
              <div
                key={mem._id}
                className="bg-white rounded-xl border border-gray-200 p-4 flex items-center justify-between"
              >
                <div>
                  <p className="font-bold text-gray-900">
                    {mem.userId?.fullName} ({mem.userId?.phone})
                  </p>
                  <p className="text-xs text-gray-500">
                    {mem.communityId?.name} • Unit {mem.unitNumber} {mem.blockOrWing}
                  </p>
                </div>
                <div className="space-x-2">
                  <button
                    type="button"
                    onClick={() => decideMembership.mutate({ id: mem._id, status: 'APPROVED' })}
                    className="px-3 py-1.5 rounded-lg bg-green-900 text-white text-xs font-semibold"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => decideMembership.mutate({ id: mem._id, status: 'REJECTED' })}
                    className="px-3 py-1.5 rounded-lg bg-red-50 text-red-700 text-xs font-semibold"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
