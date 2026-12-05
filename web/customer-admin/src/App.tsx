import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import {
  BadgeCheck,
  CreditCard,
  LayoutDashboard,
  Layers,
  LogOut,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { LoginPage } from './pages/LoginPage';
import { OperationsPage } from './pages/OperationsPage';
import { OverviewPage } from './pages/OverviewPage';
import { PaymentsDisputesPage } from './pages/PaymentsDisputesPage';
import { SettingsPage } from './pages/SettingsPage';
import { VerificationsPage } from './pages/VerificationsPage';
import { useAdminAuthStore } from './store/authStore';

const queryClient = new QueryClient();

function AdminLayout() {
  const { user, logout } = useAdminAuthStore();

  const navItems = [
    { to: '/', label: 'Overview & Revenue', icon: LayoutDashboard },
    { to: '/verifications', label: 'Verifications', icon: BadgeCheck },
    { to: '/operations', label: 'Pools, Delivery & Users', icon: Layers },
    { to: '/payments', label: 'Payments & Disputes', icon: CreditCard },
    { to: '/settings', label: 'Platform Settings', icon: Settings },
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#FAF9F6]">
      <aside className="w-full md:w-64 bg-white border-b md:border-b-0 md:border-r border-gray-200 p-4 flex flex-col">
        <div className="flex items-center gap-3 px-2 py-3 mb-4">
          <div className="h-9 w-9 rounded-xl bg-green-900 text-white flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <p className="font-bold text-gray-900 text-sm">SocietyPool</p>
            <p className="text-xs text-gray-500">Admin Console</p>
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
                    isActive ? 'bg-green-900 text-white' : 'text-gray-700 hover:bg-gray-100'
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
            <p className="text-[11px] text-gray-500 truncate">{user?.email}</p>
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
          <Route path="/verifications" element={<VerificationsPage />} />
          <Route path="/operations" element={<OperationsPage />} />
          <Route path="/payments" element={<PaymentsDisputesPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

export function App() {
  const accessToken = useAdminAuthStore((s) => s.accessToken);
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        {accessToken ? <AdminLayout /> : <LoginPage />}
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
