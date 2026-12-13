import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { User } from '../types';
import { api, getStoredToken } from '../services/api';
import { fetchWithCache, readCache, setCacheNamespace } from '../services/cache';
import { clearLocalData } from '../services/db';

interface AppContextValue {
  user: User | null;
  setUser: (u: User | null) => void;
  users: User[];
  usersById: Map<number, User>;
  refreshUsers: () => Promise<void>;
  isAdmin: boolean;
  canEdit: boolean; // workspace role allows creating/editing at all
  workspaceName: string;
  setWorkspaceName: (n: string) => void;
  demoMode: boolean;
  setDemoMode: (v: boolean) => void;
  demoEpoch: number;
  applyModeSwitch: (enabled: boolean) => Promise<void>;
}

const Ctx = createContext<AppContextValue | null>(null);

function readInitialUser(): User | null {
  try {
    if (!getStoredToken()) return null;
    const raw = localStorage.getItem('wandos_user');
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

function readInitialDemoMode(): boolean {
  try {
    const saved = localStorage.getItem('wandos_last_mode');
    if (saved === 'real') return false;
    return true;
  } catch {
    return true;
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(readInitialUser);
  const [users, setUsers] = useState<User[]>(() => readCache<User[]>('auth:users')?.data || []);
  const [workspaceName, setWorkspaceNameState] = useState(() => localStorage.getItem('wandos_ws_name') || 'WANDOS');
  const [demoMode, setDemoModeState] = useState(readInitialDemoMode);
  const [demoEpoch, setDemoEpoch] = useState(0);

  const setWorkspaceName = useCallback((n: string) => {
    setWorkspaceNameState(n);
    try { localStorage.setItem('wandos_ws_name', n); } catch {}
  }, []);

  const setDemoMode = useCallback((v: boolean) => {
    setCacheNamespace(v);
    setDemoModeState((prev) => {
      if (prev !== v) setDemoEpoch((e) => e + 1);
      return v;
    });
  }, []);

  const refreshUsers = useCallback(async () => {
    try {
      const fresh = await fetchWithCache('auth:users', () => api.getUsers(), {
        staleMs: 15_000,
        background: true,
      });
      setUsers(fresh);
    } catch {
      /* offline: keep what we have */
    }
  }, []);

  const applyModeSwitch = useCallback(async (enabled: boolean) => {
    await clearLocalData();
    setCacheNamespace(enabled);
    setDemoModeState(enabled);
    setDemoEpoch((e) => e + 1);
  }, []);

  const value = useMemo<AppContextValue>(() => {
    const map = new Map(users.map((u) => [u.id, u]));
    if (user) map.set(user.id, { ...map.get(user.id), ...user });
    return {
      user,
      setUser,
      users,
      usersById: map,
      refreshUsers,
      isAdmin: user?.role === 'admin',
      canEdit: user?.role === 'admin' || user?.role === 'member',
      workspaceName,
      setWorkspaceName,
      demoMode,
      setDemoMode,
      demoEpoch,
      applyModeSwitch,
    };
  }, [user, users, refreshUsers, workspaceName, demoMode, demoEpoch, applyModeSwitch]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}

export function displayName(u?: Pick<User, 'display_name' | 'username'> | null) {
  return u ? u.display_name || u.username : 'Unknown';
}
