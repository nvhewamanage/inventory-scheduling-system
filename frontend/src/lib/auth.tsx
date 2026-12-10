import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, AUTH_EXPIRED, tokenStore } from './api';

export interface User {
  id: number;
  username: string;
  fullName: string;
  role: { id: number; code: RoleCode; name: string };
  permissions: string[];
  locationIds: number[] | null;
  /** Branches the user is linked to, even with company-wide access (an Accountant's own branches). */
  branchIds: number[];
  isTemporary: boolean;
  mustChangePassword: boolean;
  validUntil: string | null;
}

export type RoleCode = 'HEAD' | 'FINANCE_MANAGER' | 'ACCOUNTANT' | 'COUNTER' | 'BRANCH_MANAGER' | 'STOCK_MANAGER';

interface AuthCtx {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string, remember?: boolean) => Promise<User>;
  logout: () => void;
  refresh: () => Promise<void>;
  can: (...perms: string[]) => boolean;
}

const Ctx = createContext<AuthCtx>(null as unknown as AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(!!tokenStore.get());
  const qc = useQueryClient();

  const refresh = useCallback(async () => {
    if (!tokenStore.get()) { setUser(null); setLoading(false); return; }
    try {
      setUser(await api.get<User>('/auth/me'));
    } catch {
      tokenStore.clear();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    const onExpired = () => { setUser(null); qc.clear(); };
    window.addEventListener(AUTH_EXPIRED, onExpired);
    return () => window.removeEventListener(AUTH_EXPIRED, onExpired);
  }, [qc]);

  const login = async (username: string, password: string, remember = true) => {
    const r = await api.post<{ token: string; user: User }>('/auth/login', { username, password });
    tokenStore.set(r.token, remember);
    qc.clear();
    setUser(r.user);
    return r.user;
  };

  const logout = () => {
    tokenStore.clear();
    qc.clear();
    setUser(null);
  };

  const can = useCallback((...perms: string[]) => !!user && perms.some((p) => user.permissions.includes(p)), [user]);

  return <Ctx.Provider value={{ user, loading, login, logout, refresh, can }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
