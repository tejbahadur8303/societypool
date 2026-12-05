import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, formatPaise } from '../lib/api';

interface PaymentsData {
  payments: Array<{
    _id: string;
    razorpayOrderId: string;
    amountPaise: number;
    status: string;
    customerId?: { fullName: string; phone: string };
    customerOrderId?: { _id: string; orderNumber: string };
    merchantId?: { name: string };
  }>;
  refunds: Array<{
    _id: string;
    amountPaise: number;
    reason: string;
    status: string;
    customerId?: { fullName: string };
    customerOrderId?: { orderNumber: string };
  }>;
}

interface TicketRow {
  _id: string;
  ticketNumber: string;
  category: string;
  subject: string;
  description: string;
  status: string;
  userId?: { fullName: string; phone: string };
}

export function PaymentsDisputesPage() {
  const queryClient = useQueryClient();

  const { data: payData } = useQuery({
    queryKey: ['admin-payments'],
    queryFn: () => apiRequest<PaymentsData>('/admin/payments'),
  });

  const { data: tickets = [] } = useQuery({
    queryKey: ['admin-tickets'],
    queryFn: () => apiRequest<TicketRow[]>('/admin/tickets'),
  });

  const refundMutation = useMutation({
    mutationFn: (customerOrderId: string) =>
      apiRequest('/admin/refunds', {
        method: 'POST',
        body: JSON.stringify({
          customerOrderId,
          reason: 'Admin-initiated refund',
        }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin-payments'] }),
  });

  const resolveTicket = useMutation({
    mutationFn: (ticketId: string) =>
      apiRequest(`/admin/tickets/${ticketId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'RESOLVED',
          resolutionNote: 'Resolved by platform operations team',
        }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin-tickets'] }),
  });

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Payments, Refunds & Disputes</h2>
        <p className="text-sm text-gray-500">
          Monitor individual Razorpay customer payments, automated refunds, and support disputes
        </p>
      </div>

      <section className="space-y-3">
        <h3 className="text-lg font-bold text-gray-900">
          Payments Ledger ({payData?.payments.length ?? 0})
        </h3>
        <div
          tabIndex={0}
          role="region"
          aria-label="Payments ledger table"
          className="table-wrapper bg-white rounded-2xl border border-gray-200"
        >
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-gray-50 border-b border-gray-200 text-xs uppercase text-gray-600">
              <tr>
                <th className="py-3 px-4">Order</th>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Merchant</th>
                <th className="py-3 px-4">Amount</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {(payData?.payments ?? []).map((p) => (
                <tr key={p._id}>
                  <th className="py-3 px-4 font-semibold">{p.customerOrderId?.orderNumber}</th>
                  <td className="py-3 px-4">{p.customerId?.fullName}</td>
                  <td className="py-3 px-4">{p.merchantId?.name}</td>
                  <td className="py-3 px-4 font-bold">{formatPaise(p.amountPaise)}</td>
                  <td className="py-3 px-4 font-semibold">{p.status}</td>
                  <td className="py-3 px-4 text-right">
                    {p.status === 'CAPTURED' && p.customerOrderId?._id && (
                      <button
                        type="button"
                        onClick={() => refundMutation.mutate(p.customerOrderId!._id)}
                        className="px-3 py-1 rounded-lg bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100"
                      >
                        Issue Refund
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-lg font-bold text-gray-900">Support & Disputes ({tickets.length})</h3>
        <div className="grid gap-3">
          {tickets.map((t) => (
            <div
              key={t._id}
              className="bg-white rounded-xl border border-gray-200 p-4 flex items-center justify-between gap-4"
            >
              <div>
                <p className="font-bold text-gray-900">
                  {t.ticketNumber} — {t.subject}
                </p>
                <p className="text-xs text-gray-500 mt-1">{t.description}</p>
                <p className="text-xs text-gray-400 mt-1">
                  {t.userId?.fullName} ({t.userId?.phone}) • {t.category}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-gray-100">
                  {t.status}
                </span>
                {t.status !== 'RESOLVED' && (
                  <button
                    type="button"
                    onClick={() => resolveTicket.mutate(t._id)}
                    className="px-3 py-1.5 rounded-lg bg-green-900 text-white text-xs font-semibold"
                  >
                    Resolve
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
