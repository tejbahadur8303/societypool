import { useState, type FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAdminAuthStore, type AdminUser } from '../store/authStore';

export function LoginPage() {
  const setAuth = useAdminAuthStore((s) => s.setAuth);
  const [identifier, setIdentifier] = useState('admin@societypool.in');
  const [password, setPassword] = useState('SocietyPool@123');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{
        user: AdminUser;
        tokens: { accessToken: string };
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });

      if (res.user.role !== 'ADMIN') {
        throw new Error('Administrator privileges are required to access this console.');
      }
      setAuth({ accessToken: res.tokens.accessToken, user: res.user });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-gray-200 p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-11 w-11 rounded-xl bg-green-900 text-white flex items-center justify-center">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900">SocietyPool Admin</h1>
            <p className="text-xs text-gray-500">Operations, Verifications & Governance</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Admin Email</label>
            <input
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm focus:border-green-800 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Password</label>
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm focus:border-green-800 focus:outline-none"
            />
          </div>
          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-green-900 text-white py-2.5 text-sm font-semibold hover:bg-green-800 disabled:opacity-60"
          >
            {loading ? 'Signing in...' : 'Sign In to Admin Console'}
          </button>
        </form>
      </div>
    </div>
  );
}
