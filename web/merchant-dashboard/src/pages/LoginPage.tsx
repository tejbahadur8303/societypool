import { useState, type FormEvent } from 'react';
import { Store } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuthStore, type AuthUser } from '../store/authStore';

export function LoginPage() {
  const setAuth = useAuthStore((s) => s.setAuth);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [identifier, setIdentifier] = useState('merchant@societypool.in');
  const [password, setPassword] = useState('SocietyPool@123');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('+919900000099');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await apiRequest<{
          user: AuthUser;
          tokens: { accessToken: string; refreshToken: string };
        }>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ identifier, password }),
        });
        if (!['MERCHANT', 'ADMIN'].includes(res.user.role)) {
          throw new Error('This portal is for registered merchants only.');
        }
        setAuth({
          accessToken: res.tokens.accessToken,
          refreshToken: res.tokens.refreshToken,
          user: res.user,
        });
      } else {
        const res = await apiRequest<{
          user: AuthUser;
          tokens: { accessToken: string; refreshToken: string };
        }>('/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            phone,
            email: identifier,
            password,
            fullName,
            role: 'MERCHANT',
          }),
        });
        setAuth({
          accessToken: res.tokens.accessToken,
          refreshToken: res.tokens.refreshToken,
          user: res.user,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-gray-200 p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-11 w-11 rounded-xl bg-green-900 text-white flex items-center justify-center">
            <Store className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900">SocietyPool Merchant</h1>
            <p className="text-xs text-gray-500">Together We Order. Together We Save.</p>
          </div>
        </div>

        <div className="flex gap-2 p-1 bg-gray-100 rounded-xl mb-6">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${
              mode === 'login' ? 'bg-white shadow-xs text-green-900' : 'text-gray-600'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${
              mode === 'register' ? 'bg-white shadow-xs text-green-900' : 'text-gray-600'
            }`}
          >
            Register Shop Owner
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Owner Full Name
                </label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm focus:border-green-800 focus:outline-none"
                  placeholder="Ramesh Verma"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Phone Number
                </label>
                <input
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm focus:border-green-800 focus:outline-none"
                  placeholder="+919900000099"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Email or Phone
            </label>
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
            className="w-full rounded-xl bg-green-900 text-white py-2.5 text-sm font-semibold hover:bg-green-800 disabled:opacity-60 transition"
          >
            {loading ? 'Please wait...' : mode === 'login' ? 'Sign In to Dashboard' : 'Create Account'}
          </button>
        </form>
      </div>
    </div>
  );
}
