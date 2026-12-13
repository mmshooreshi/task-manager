import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { User } from '../types';
import { api } from '../services/api';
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

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [workspaceName, setWorkspaceName] = useState('WANDOS');
  const [demoMode, setDemoMode] = useState(false);
  const [demoEpoch, setDemoEpoch] = useState(0);

  const refreshUsers = useCallback(async () => {
    try {
      setUsers(await api.getUsers());
    } catch {
      /* offline: keep what we have */
    }
  }, []);

  const applyModeSwitch = useCallback(async (enabled: boolean) => {
    await clearLocalData();
    setDemoMode(enabled);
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
