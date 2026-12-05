import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { CheckCircle2, Clock, Users, X } from 'lucide-react';
import { apiRequest, formatPaise } from '../lib/api';
import { useAuthStore } from '../store/authStore';
import type { OrderPoolItem, PoolDetailResponse } from '../types/merchant';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:4000';

export function PoolsPage() {
  const queryClient = useQueryClient();
  const accessToken = useAuthStore((s) => s.accessToken);
  const [selectedPoolId, setSelectedPoolId] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const { data: pools = [], isLoading } = useQuery({
    queryKey: ['merchant-pools'],
    queryFn: () => apiRequest<OrderPoolItem[]>('/pools'),
  });

  const { data: poolDetail } = useQuery({
    queryKey: ['merchant-pool-detail', selectedPoolId],
    queryFn: () => apiRequest<PoolDetailResponse>(`/pools/${selectedPoolId}`),
    enabled: Boolean(selectedPoolId),
  });

  useEffect(() => {
    if (!accessToken) return;
    const socket = io(SOCKET_URL, {
      auth: { token: accessToken },
      transports: ['websocket'],
    });
    socket.on('pool:merchant_update', () => {
      void queryClient.invalidateQueries({ queryKey: ['merchant-pools'] });
      if (selectedPoolId) {
        void queryClient.invalidateQueries({ queryKey: ['merchant-pool-detail', selectedPoolId] });
      }
    });
    return () => {
      socket.disconnect();
    };
  }, [accessToken, queryClient, selectedPoolId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (selectedPoolId && !dialog.open) {
      dialog.showModal();
    } else if (!selectedPoolId && dialog.open) {
      dialog.close();
    }
  }, [selectedPoolId]);

  const actionMutation = useMutation({
    mutationFn: ({
      poolId,
      action,
      forceAcceptBelowThreshold,
    }: {
      poolId: string;
      action: string;
      forceAcceptBelowThreshold?: boolean;
    }) =>
      apiRequest(`/pools/${poolId}/${action}`, {
        method: 'POST',
        body: JSON.stringify({
          forceAcceptBelowThreshold,
          ...(action === 'reject' ? { reason: 'Rejected by merchant from dashboard' } : {}),
        }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['merchant-pools'] });
      void queryClient.invalidateQueries({ queryKey: ['merchant-analytics'] });
      if (selectedPoolId) {
        void queryClient.invalidateQueries({ queryKey: ['merchant-pool-detail', selectedPoolId] });
      }
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Neighbourhood Order Pools</h2>
          <p className="text-sm text-gray-500">
            Receive aggregated community pools with clearly separated customer sub-orders
          </p>
        </div>
      </div>

      {isLoading ? (
        <div className="h-48 rounded-2xl bg-gray-200 animate-pulse" />
      ) : pools.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center text-gray-500">
          No order pools yet. Active community pools will appear here in real time.
        </div>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-label="Neighbourhood order pools table"
          className="table-wrapper bg-white rounded-2xl border border-gray-200"
        >
          <table className="w-full text-left border-collapse">
            <thead className="bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-600 uppercase">
              <tr>
                <th className="py-3.5 px-4">Pool Code</th>
                <th className="py-3.5 px-4">Community</th>
                <th className="py-3.5 px-4">Combined Value</th>
                <th className="py-3.5 px-4">Participants</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4">Deadline</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-sm">
              {pools.map((pool) => {
                const thresholdMet = pool.confirmedAmountPaise >= pool.minThresholdPaise;
                return (
                  <tr key={pool._id} className="hover:bg-gray-50/60">
                    <th className="py-3.5 px-4 font-bold text-gray-900">{pool.poolCode}</th>
                    <td className="py-3.5 px-4 text-gray-700">
                      {pool.communityId?.name || 'Neighbourhood'}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="font-bold text-gray-900">
                        {formatPaise(pool.confirmedAmountPaise)}
                      </span>{' '}
                      <span className="text-xs text-gray-500">
                        / {formatPaise(pool.minThresholdPaise)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="inline-flex items-center gap-1 text-gray-700">
                        <Users className="w-4 h-4 text-green-800" />
                        {pool.participantCount}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          pool.status === 'COMPLETED' || pool.status === 'THRESHOLD_REACHED'
                            ? 'bg-green-100 text-green-900'
                            : pool.status === 'CANCELLED' || pool.status === 'EXPIRED'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {pool.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-gray-500">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {new Date(pool.closesAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedPoolId(pool._id)}
                        className="px-3 py-1.5 rounded-lg border border-gray-300 text-xs font-semibold hover:bg-gray-100"
                      >
                        Sub-Orders
                      </button>
                      {['OPEN', 'THRESHOLD_REACHED', 'PAYMENT_PENDING'].includes(pool.status) && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              actionMutation.mutate({
                                poolId: pool._id,
                                action: 'accept',
                                forceAcceptBelowThreshold: !thresholdMet,
                              })
                            }
                            className="px-3 py-1.5 rounded-lg bg-green-900 text-white text-xs font-semibold hover:bg-green-800"
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              actionMutation.mutate({ poolId: pool._id, action: 'reject' })
                            }
                            className="px-3 py-1.5 rounded-lg bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100"
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {pool.status === 'CONFIRMED' && (
                        <button
                          type="button"
                          onClick={() =>
                            actionMutation.mutate({ poolId: pool._id, action: 'preparing' })
                          }
                          className="px-3 py-1.5 rounded-lg bg-green-900 text-white text-xs font-semibold"
                        >
                          Start Preparing
                        </button>
                      )}
                      {pool.status === 'PREPARING' && (
                        <button
                          type="button"
                          onClick={() =>
                            actionMutation.mutate({ poolId: pool._id, action: 'ready' })
                          }
                          className="px-3 py-1.5 rounded-lg bg-green-900 text-white text-xs font-semibold"
                        >
                          Mark Ready
                        </button>
                      )}
                      {pool.status === 'READY_FOR_DELIVERY' && (
                        <button
                          type="button"
                          onClick={() =>
                            actionMutation.mutate({ poolId: pool._id, action: 'handover' })
                          }
                          className="px-3 py-1.5 rounded-lg bg-green-900 text-white text-xs font-semibold"
                        >
                          Hand Over
                        </button>
                      )}
                      {pool.status === 'OUT_FOR_DELIVERY' && (
                        <button
                          type="button"
                          onClick={() =>
                            actionMutation.mutate({ poolId: pool._id, action: 'complete' })
                          }
                          className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold"
                        >
                          Complete
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <dialog
        ref={dialogRef}
        aria-labelledby="pool-detail-title"
        onClose={() => setSelectedPoolId(null)}
        className="m-auto rounded-2xl border border-gray-200 p-0 w-full max-w-2xl bg-white shadow-xl"
      >
        {poolDetail && (
          <div className="p-6 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h1 id="pool-detail-title" className="text-lg font-bold text-gray-900">
                  Pool {poolDetail.pool.poolCode} — Separated Customer Sub-Orders
                </h1>
                <p className="text-xs text-gray-500">
                  Combined confirmed total: {formatPaise(poolDetail.pool.confirmedAmountPaise)} •{' '}
                  {poolDetail.pool.participantCount} participants
                </p>
              </div>
              <button
                type="button"
                aria-label="Close dialog"
                onClick={() => setSelectedPoolId(null)}
                className="p-1.5 rounded-lg hover:bg-gray-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
              {poolDetail.subOrders.map((sub) => (
                <div
                  key={sub.orderId}
                  className="rounded-xl border border-gray-200 p-4 bg-gray-50/70 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-bold text-gray-900">{sub.customerName}</span>{' '}
                      <span className="text-xs text-gray-500">
                        ({sub.deliveryAddressSnapshot?.flatOrRoom}{' '}
                        {sub.deliveryAddressSnapshot?.buildingOrBlock})
                      </span>
                      <p className="text-xs text-gray-500">{sub.orderNumber}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-green-900">{formatPaise(sub.subtotalPaise)}</p>
                      <span className="inline-flex items-center gap-1 text-xs text-gray-600">
                        <CheckCircle2 className="w-3.5 h-3.5 text-green-700" />
                        {sub.status}
                      </span>
                    </div>
                  </div>
                  <ul className="text-xs text-gray-700 space-y-1 border-t border-gray-200 pt-2">
                    {sub.items.map((item) => (
                      <li key={item._id} className="flex justify-between">
                        <span>
                          {item.quantity} × {item.productName}
                        </span>
                        <span className="font-medium">{formatPaise(item.lineTotalPaise)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
