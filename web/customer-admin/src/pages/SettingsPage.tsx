import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';

interface SettingsResponse {
  settings: {
    commissionBps: number;
    defaultPoolWindowMinutes: number;
    minPoolThresholdPaise: number;
    maxPoolParticipants: number;
    autoRefundExpiredPools: boolean;
  };
  recentAuditLogs: Array<{
    _id: string;
    action: string;
    entityType: string;
    actorRole?: string;
    createdAt: string;
  }>;
}

export function SettingsPage() {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () => apiRequest<SettingsResponse>('/admin/settings'),
  });

  const [commissionBps, setCommissionBps] = useState('500');
  const [defaultPoolWindowMinutes, setDefaultPoolWindowMinutes] = useState('30');
  const [minThresholdRupees, setMinThresholdRupees] = useState('200');
  const [maxPoolParticipants, setMaxPoolParticipants] = useState('20');
  const [autoRefundExpiredPools, setAutoRefundExpiredPools] = useState(true);

  useEffect(() => {
    if (!data?.settings) return;
    setCommissionBps(String(data.settings.commissionBps));
    setDefaultPoolWindowMinutes(String(data.settings.defaultPoolWindowMinutes));
    setMinThresholdRupees(String(data.settings.minPoolThresholdPaise / 100));
    setMaxPoolParticipants(String(data.settings.maxPoolParticipants));
    setAutoRefundExpiredPools(data.settings.autoRefundExpiredPools);
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiRequest('/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          commissionBps: Number(commissionBps),
          defaultPoolWindowMinutes: Number(defaultPoolWindowMinutes),
          minPoolThresholdPaise: Math.round(Number(minThresholdRupees) * 100),
          maxPoolParticipants: Number(maxPoolParticipants),
          autoRefundExpiredPools,
        }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin-settings'] }),
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    saveMutation.mutate();
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Platform Settings & Audit Trail</h2>
        <p className="text-sm text-gray-500">Global commission rates, pooling guardrails, and security audit logs</p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="max-w-xl bg-white rounded-2xl border border-gray-200 p-6 space-y-4"
      >
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Commission (basis points, 500 = 5%)
            </label>
            <input
              type="number"
              value={commissionBps}
              onChange={(e) => setCommissionBps(e.target.value)}
              className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Default Pool Window (mins)
            </label>
            <input
              type="number"
              value={defaultPoolWindowMinutes}
              onChange={(e) => setDefaultPoolWindowMinutes(e.target.value)}
              className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Default Min Threshold (₹)
            </label>
            <input
              type="number"
              value={minThresholdRupees}
              onChange={(e) => setMinThresholdRupees(e.target.value)}
              className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Max Participants / Pool
            </label>
            <input
              type="number"
              value={maxPoolParticipants}
              onChange={(e) => setMaxPoolParticipants(e.target.value)}
              className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input
            type="checkbox"
            checked={autoRefundExpiredPools}
            onChange={(e) => setAutoRefundExpiredPools(e.target.checked)}
          />
          Automatically refund paid sub-orders when a pool expires
        </label>
        <button
          type="submit"
          className="rounded-xl bg-green-900 text-white px-5 py-2.5 text-sm font-semibold hover:bg-green-800"
        >
          {saveMutation.isPending ? 'Saving...' : 'Update Settings'}
        </button>
      </form>

      <section className="space-y-3">
        <h3 className="text-lg font-bold text-gray-900">Recent Security & Admin Audit Logs</h3>
        <div className="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100">
          {(data?.recentAuditLogs ?? []).map((log) => (
            <div key={log._id} className="px-4 py-3 flex items-center justify-between text-xs">
              <div>
                <span className="font-bold text-gray-900">{log.action}</span>{' '}
                <span className="text-gray-500">({log.entityType})</span>
              </div>
              <span className="text-gray-400">
                {new Date(log.createdAt).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
