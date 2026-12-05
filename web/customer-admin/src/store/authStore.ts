import { create } from 'zustand';

export interface AdminUser {
  id: string;
  phone: string;
  email?: string;
  fullName: string;
  role: string;
}

interface AdminAuthState {
  accessToken: string | null;
  user: AdminUser | null;
  setAuth: (payload: { accessToken: string; user: AdminUser }) => void;
  logout: () => void;
}

const STORAGE_KEY = 'sp_admin_auth';

function loadInitial(): Pick<AdminAuthState, 'accessToken' | 'user'> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { accessToken: null, user: null };
    return JSON.parse(raw) as Pick<AdminAuthState, 'accessToken' | 'user'>;
  } catch {
    return { accessToken: null, user: null };
  }
}

export const useAdminAuthStore = create<AdminAuthState>((set) => ({
  ...loadInitial(),
  setAuth: (payload) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    set(payload);
  },
  logout: () => {
    localStorage.removeItem(STORAGE_KEY);
    set({ accessToken: null, user: null });
  },
}));
