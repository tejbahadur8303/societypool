import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import type { MerchantProfile } from '../types/merchant';

export function SettingsPage() {
  const queryClient = useQueryClient();
  const { data: merchant, error } = useQuery({
    queryKey: ['merchant-mine'],
    queryFn: () => apiRequest<MerchantProfile>('/merchants/mine'),
    retry: false,
  });

  const isRegistering = Boolean(error);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [phone, setPhone] = useState('+919900000002');
  const [addressLine, setAddressLine] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [pincode, setPincode] = useState('560048');
  const [minThresholdRupees, setMinThresholdRupees] = useState('200');
  const [serviceRadiusMeters, setServiceRadiusMeters] = useState('3000');
  const [openTime, setOpenTime] = useState('07:00');
  const [closeTime, setCloseTime] = useState('22:30');
  const [isOpenNow, setIsOpenNow] = useState(true);
  const [isDeliveryAvailable, setIsDeliveryAvailable] = useState(true);
  const [savedBanner, setSavedBanner] = useState(false);

  useEffect(() => {
    if (!merchant) return;
    setName(merchant.name);
    setDescription(merchant.description);
    setPhone(merchant.phone);
    setAddressLine(merchant.addressLine);
    setCity(merchant.city);
    setPincode(merchant.pincode);
    setMinThresholdRupees(String(merchant.minPoolThresholdPaise / 100));
    setServiceRadiusMeters(String(merchant.serviceRadiusMeters));
    setOpenTime(merchant.operatingHours.openTime);
    setCloseTime(merchant.operatingHours.closeTime);
    setIsOpenNow(merchant.operatingHours.isOpenNow);
    setIsDeliveryAvailable(merchant.isDeliveryAvailable);
  }, [merchant]);

  const mutation = useMutation({
    mutationFn: () => {
      const payload = {
        name,
        description,
        phone,
        addressLine,
        city,
        pincode,
        categories: merchant?.categories ?? ['GROCERY'],
        latitude: 12.9716,
        longitude: 77.5946,
        minPoolThresholdPaise: Math.round(Number(minThresholdRupees) * 100),
        serviceRadiusMeters: Number(serviceRadiusMeters),
        isDeliveryAvailable,
        operatingHours: { openTime, closeTime, isOpenNow },
      };

      if (merchant) {
        return apiRequest(`/merchants/${merchant._id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiRequest('/merchants', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      setSavedBanner(true);
      void queryClient.invalidateQueries({ queryKey: ['merchant-mine'] });
      void queryClient.invalidateQueries({ queryKey: ['merchant-analytics'] });
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSavedBanner(false);
    mutation.mutate();
  }

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">
          {isRegistering ? 'Register Your Local Shop' : 'Shop & Pooling Settings'}
        </h2>
        <p className="text-sm text-gray-500">
          Configure operating hours, service radius, delivery availability, and minimum pool threshold
        </p>
      </div>

      {merchant && (
        <div className="rounded-xl bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-900 font-medium">
          Verification Status: <strong>{merchant.verificationStatus}</strong>
        </div>
      )}

      {savedBanner && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-900">
          Shop settings saved successfully.
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-gray-200 p-6 space-y-4">
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Shop Name</label>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Description</label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm"
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Phone</label>
            <input
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Min Pool Threshold (₹)
            </label>
            <input
              required
              type="number"
              min="50"
              value={minThresholdRupees}
              onChange={(e) => setMinThresholdRupees(e.target.value)}
              className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Service Radius (meters)
            </label>
            <input
              required
              type="number"
              min="200"
              value={serviceRadiusMeters}
              onChange={(e) => setServiceRadiusMeters(e.target.value)}
              className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Pincode</label>
            <input
              required
              value={pincode}
              onChange={(e) => setPincode(e.target.value)}
              className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Opens At</label>
            <input
              value={openTime}
              onChange={(e) => setOpenTime(e.target.value)}
              className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Closes At</label>
            <input
              value={closeTime}
              onChange={(e) => setCloseTime(e.target.value)}
              className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">Address</label>
          <input
            required
            value={addressLine}
            onChange={(e) => setAddressLine(e.target.value)}
            className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm"
          />
        </div>
        <div className="flex gap-6 pt-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isOpenNow}
              onChange={(e) => setIsOpenNow(e.target.checked)}
            />
            Shop Open Now
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isDeliveryAvailable}
              onChange={(e) => setIsDeliveryAvailable(e.target.checked)}
            />
            Pooled Delivery Available
          </label>
        </div>

        <button
          type="submit"
          disabled={mutation.isPending}
          className="rounded-xl bg-green-900 text-white px-5 py-2.5 text-sm font-semibold hover:bg-green-800"
        >
          {mutation.isPending ? 'Saving...' : isRegistering ? 'Register Shop' : 'Save Settings'}
        </button>
      </form>
    </div>
  );
}
