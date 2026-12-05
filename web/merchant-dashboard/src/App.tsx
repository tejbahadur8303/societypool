import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { LayoutDashboard, Layers, LogOut, Package, Settings, Store } from 'lucide-react';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { PoolsPage } from './pages/PoolsPage';
import { ProductsPage } from './pages/ProductsPage';
import { SettingsPage } from './pages/SettingsPage';
import { useAuthStore } from './store/authStore';

const queryClient = new QueryClient();

function DashboardLayout() {
  const { user, logout } = useAuthStore();

  const navItems = [
    { to: '/', label: 'Overview & Analytics', icon: LayoutDashboard },
    { to: '/pools', label: 'Order Pools', icon: Layers },
    { to: '/products', label: 'Products', icon: Package },
    { to: '/settings', label: 'Shop Settings', icon: Settings },
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#FAF9F6]">
      <aside className="w-full md:w-64 bg-white border-b md:border-b-0 md:border-r border-gray-200 p-4 flex flex-col">
        <div className="flex items-center gap-3 px-2 py-3 mb-4">
          <div className="h-9 w-9 rounded-xl bg-green-900 text-white flex items-center justify-center">
            <Store className="w-5 h-5" />
          </div>
          <div>
            <p className="font-bold text-gray-900 text-sm">SocietyPool</p>
            <p className="text-xs text-gray-500">Merchant Portal</p>
          </div>
        </div>

        <nav className="flex md:flex-col gap-1 overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap transition ${
                    isActive
                      ? 'bg-green-900 text-white'
                      : 'text-gray-700 hover:bg-gray-100'
                  }`
                }
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </NavLink>
            );
          })}
        </nav>

        <div className="mt-auto pt-4 border-t border-gray-100 hidden md:flex items-center justify-between">
          <div className="min-w-0">
            <p className="text-xs font-bold text-gray-900 truncate">{user?.fullName}</p>
            <p className="text-[11px] text-gray-500 truncate">{user?.email || user?.phone}</p>
          </div>
          <button
            type="button"
            onClick={logout}
            title="Logout"
            className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 hover:text-red-600"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      <main className="flex-1 p-5 md:p-8 max-w-7xl w-full mx-auto">
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/pools" element={<PoolsPage />} />
          <Route path="/products" element={<ProductsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

export function App() {
  const accessToken = useAuthStore((s) => s.accessToken);

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        {accessToken ? <DashboardLayout /> : <LoginPage />}
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
