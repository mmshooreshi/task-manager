import React, { useEffect, useState } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { api, getStoredToken, removeStoredToken } from './services/api';
import { clearLocalData } from './services/db';
import { useApp } from './context/AppContext';
import { UndoProvider } from './context/UndoContext';
import { AppHeader } from './components/AppHeader';
import { AuthScreen } from './components/AuthScreen';
import { ProfileModal } from './components/ProfileModal';
import { TasksPage } from './pages/TasksPage';
import { AdminPage } from './pages/AdminPage';
import { PrintHubPage } from './pages/PrintHubPage';
import { LibraryPage } from './pages/LibraryPage';

const App: React.FC = () => {
  const { user, setUser, refreshUsers, isAdmin, setWorkspaceName, setDemoMode, demoEpoch } = useApp();
  const [booting, setBooting] = useState(Boolean(getStoredToken()));
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [profileOpen, setProfileOpen] = useState(false);

  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    const unauthorized = () => setUser(null);
    window.addEventListener('wandos-unauthorized', unauthorized);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      window.removeEventListener('wandos-unauthorized', unauthorized);
    };
  }, [setUser]);

  useEffect(() => {
    api.getConfig().then((c) => {
      setWorkspaceName(c.workspace_name);
      setDemoMode(Boolean(c.demo_mode));
    }).catch(() => {});
    if (!getStoredToken()) return;
    api.getMe()
      .then((me) => setUser(me))
      .catch((e) => {
        // Offline with a saved session: let the cached data show
        if (!navigator.onLine) {
          const cached = localStorage.getItem('wandos_user');
          if (cached) setUser(JSON.parse(cached));
        } else if (String(e.message) === 'Unauthorized') {
          removeStoredToken();
        }
      })
      .finally(() => setBooting(false));
  }, [setUser, setWorkspaceName]);

  useEffect(() => {
    if (user) {
      localStorage.setItem('wandos_user', JSON.stringify(user));
      refreshUsers();
    }
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const logout = async () => {
    removeStoredToken();
    localStorage.removeItem('wandos_user');
    await clearLocalData();
    setUser(null);
  };

  if (booting) {
    return <div className="min-h-dvh bg-[#0d1117] flex items-center justify-center text-xs text-slate-500">Loading…</div>;
  }
  if (!user) return <AuthScreen onAuthSuccess={setUser} />;

  return (
    <UndoProvider>
      <div className="min-h-dvh bg-[#0d1117] text-slate-100 flex flex-col antialiased">
        <AppHeader isOnline={isOnline} onOpenProfile={() => setProfileOpen(true)} onLogout={logout} />
        <Routes key={demoEpoch}>
          <Route path="/" element={<TasksPage isOnline={isOnline} />} />
          <Route path="/prints" element={<PrintHubPage />} />
          <Route path="/library" element={<LibraryPage />} />
          <Route path="/admin/*" element={isAdmin ? <AdminPage /> : <Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <ProfileModal isOpen={profileOpen} onClose={() => setProfileOpen(false)} />
      </div>
    </UndoProvider>
  );
};

export default App;
