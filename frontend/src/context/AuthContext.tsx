import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, setCsrfToken } from '@/lib/api';

export interface CurrentUser {
  id: string;
  fullName: string;
  username: string;
  email: string;
  employeeId: string | null;
  roleId: string;
  roleName: 'SUPER_ADMIN' | 'ADMIN' | 'SUPERVISOR' | 'EMPLOYEE';
  roleDisplayName: string;
  departmentId: string | null;
  teamId: string | null;
  supervisorId: string | null;
  jobTitle: string | null;
  phone: string | null;
  avatarPath: string | null;
  monitoringMode: 'GLOBAL' | 'RESTRICTED' | 'DISABLED';
  themePreference: string;
  permissions: string[];
  scopeTeamIds: string[];
  scopeDepartmentIds: string[];
  department?: { id: string; name: string } | null;
  team?: { id: string; name: string } | null;
  supervisor?: { id: string; fullName: string; email: string; jobTitle: string | null } | null;
}

interface AuthContextValue {
  user: CurrentUser | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<CurrentUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  hasPermission: (key: string) => boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isSupervisor: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const data = await api.get('/api/auth/me');
      setUser(data.user);
      setCsrfToken(data.csrfToken || null);
    } catch {
      setUser(null);
      setCsrfToken(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = async (identifier: string, password: string): Promise<CurrentUser> => {
    const data = await api.post('/api/auth/login', { identifier, password });
    setCsrfToken(data.csrfToken || null);
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    try {
      await api.post('/api/auth/logout');
    } finally {
      setUser(null);
      setCsrfToken(null);
    }
  };

  const hasPermission = useCallback(
    (key: string) => {
      if (!user) return false;
      if (user.roleName === 'SUPER_ADMIN') return true;
      return user.permissions.includes(key);
    },
    [user]
  );

  const isSuperAdmin = user?.roleName === 'SUPER_ADMIN';
  const isAdmin = user?.roleName === 'SUPER_ADMIN' || user?.roleName === 'ADMIN';
  const isSupervisor = user?.roleName === 'SUPERVISOR';

  return (
    <AuthContext.Provider
      value={{ user, loading, login, logout, refreshUser, hasPermission, isAdmin, isSuperAdmin, isSupervisor }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
