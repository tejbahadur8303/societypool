import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Edit2, Plus, Trash2, X } from 'lucide-react';
import { apiRequest, formatPaise } from '../lib/api';
import type { MerchantProfile, ProductItem } from '../types/merchant';

export function ProductsPage() {
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProductItem | null>(null);

  const [name, setName] = useState('');
  const [categoryName, setCategoryName] = useState('Grocery');
  const [description, setDescription] = useState('');
  const [unitLabel, setUnitLabel] = useState('500 g');
  const [priceRupees, setPriceRupees] = useState('50');
  const [stockQuantity, setStockQuantity] = useState('40');
  const [imageUrl, setImageUrl] = useState('');
  const [isDailyEssential, setIsDailyEssential] = useState(false);

  const { data: merchant } = useQuery({
    queryKey: ['merchant-mine'],
    queryFn: () => apiRequest<MerchantProfile>('/merchants/mine'),
  });

  const { data: products = [], isLoading } = useQuery({
    queryKey: ['merchant-products', merchant?._id],
    queryFn: () =>
      apiRequest<ProductItem[]>(
        `/products?merchantId=${merchant!._id}&includeUnavailable=true`,
      ),
    enabled: Boolean(merchant?._id),
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (modalOpen && !dialog.open) dialog.showModal();
    else if (!modalOpen && dialog.open) dialog.close();
  }, [modalOpen]);

  function openCreate() {
    setEditing(null);
    setName('');
    setCategoryName('Grocery');
    setDescription('');
    setUnitLabel('500 g');
    setPriceRupees('50');
    setStockQuantity('40');
    setImageUrl('');
    setIsDailyEssential(false);
    setModalOpen(true);
  }

  function openEdit(product: ProductItem) {
    setEditing(product);
    setName(product.name);
    setCategoryName(product.categoryName);
    setDescription(product.description);
    setUnitLabel(product.unitLabel);
    setPriceRupees(String(product.pricePaise / 100));
    setStockQuantity(String(product.stockQuantity));
    setImageUrl(product.imageUrl);
    setIsDailyEssential(product.isDailyEssential);
    setModalOpen(true);
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        merchantId: merchant?._id,
        name,
        categoryName,
        description,
        unitLabel,
        pricePaise: Math.round(Number(priceRupees) * 100),
        stockQuantity: Number(stockQuantity),
        imageUrl,
        isDailyEssential,
      };
      if (editing) {
        return apiRequest(`/products/${editing._id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiRequest('/products', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      setModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['merchant-products'] });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: (product: ProductItem) =>
      apiRequest(`/products/${product._id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isAvailable: !product.isAvailable }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['merchant-products'] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/products/${id}`, { method: 'DELETE' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['merchant-products'] }),
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    saveMutation.mutate();
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Product Catalogue</h2>
          <p className="text-sm text-gray-500">Manage inventory, prices, and product availability</p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          disabled={!merchant}
          className="inline-flex items-center gap-2 rounded-xl bg-green-900 text-white px-4 py-2.5 text-sm font-semibold hover:bg-green-800 disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          Add Product
        </button>
      </div>

      {isLoading ? (
        <div className="h-48 rounded-2xl bg-gray-200 animate-pulse" />
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-label="Merchant product catalogue table"
          className="table-wrapper bg-white rounded-2xl border border-gray-200"
        >
          <table className="w-full text-left border-collapse">
            <thead className="bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-600 uppercase">
              <tr>
                <th className="py-3.5 px-4">Product</th>
                <th className="py-3.5 px-4">Category</th>
                <th className="py-3.5 px-4">Price</th>
                <th className="py-3.5 px-4">Stock</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-sm">
              {products.map((p) => (
                <tr key={p._id} className="hover:bg-gray-50/60">
                  <th className="py-3.5 px-4 font-semibold text-gray-900">
                    <div>{p.name}</div>
                    <div className="text-xs font-normal text-gray-500">{p.unitLabel}</div>
                  </th>
                  <td className="py-3.5 px-4 text-gray-700">{p.categoryName}</td>
                  <td className="py-3.5 px-4 font-bold text-gray-900">{formatPaise(p.pricePaise)}</td>
                  <td className="py-3.5 px-4">{p.stockQuantity}</td>
                  <td className="py-3.5 px-4">
                    <button
                      type="button"
                      onClick={() => toggleMutation.mutate(p)}
                      className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                        p.isAvailable
                          ? 'bg-green-100 text-green-900'
                          : 'bg-gray-100 text-gray-600'
                      }`}
                    >
                      {p.isAvailable ? 'Enabled' : 'Disabled'}
                    </button>
                  </td>
                  <td className="py-3.5 px-4 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      className="p-1.5 rounded-lg border border-gray-200 hover:bg-gray-100"
                      aria-label={`Edit ${p.name}`}
                    >
                      <Edit2 className="w-4 h-4 text-gray-700" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(p._id)}
                      className="p-1.5 rounded-lg border border-red-200 hover:bg-red-50"
                      aria-label={`Delete ${p.name}`}
                    >
                      <Trash2 className="w-4 h-4 text-red-600" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <dialog
        ref={dialogRef}
        aria-labelledby="product-modal-title"
        onClose={() => setModalOpen(false)}
        className="m-auto rounded-2xl border border-gray-200 p-0 w-full max-w-lg bg-white shadow-xl"
      >
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h1 id="product-modal-title" className="text-lg font-bold text-gray-900">
              {editing ? 'Edit Product' : 'Add Product'}
            </h1>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="p-1.5 rounded-lg hover:bg-gray-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-gray-700 mb-1">Product Name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Category</label>
              <input
                required
                value={categoryName}
                onChange={(e) => setCategoryName(e.target.value)}
                className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Unit Label</label>
              <input
                required
                value={unitLabel}
                onChange={(e) => setUnitLabel(e.target.value)}
                className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Price (₹)</label>
              <input
                required
                type="number"
                min="1"
                step="0.01"
                value={priceRupees}
                onChange={(e) => setPriceRupees(e.target.value)}
                className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Stock Qty</label>
              <input
                required
                type="number"
                min="0"
                value={stockQuantity}
                onChange={(e) => setStockQuantity(e.target.value)}
                className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-gray-700 mb-1">Image URL</label>
              <input
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
                placeholder="https://..."
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-gray-700 mb-1">Description</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
            <label className="col-span-2 flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={isDailyEssential}
                onChange={(e) => setIsDailyEssential(e.target.checked)}
              />
              Mark as Daily Essential
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-gray-300 text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="px-4 py-2 rounded-xl bg-green-900 text-white text-sm font-semibold hover:bg-green-800"
            >
              {saveMutation.isPending ? 'Saving...' : 'Save Product'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
