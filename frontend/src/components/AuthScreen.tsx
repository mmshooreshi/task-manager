import React, { useEffect, useState } from 'react';
import { Lock, Mail, User as UserIcon, Sparkles } from 'lucide-react';
import { api, setStoredToken } from '../services/api';
import { PublicConfig, User } from '../types';

const input =
  'w-full bg-[#101214] border border-[#2d343b] rounded-xl pl-9 pr-3 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-accent-500';

export const AuthScreen: React.FC<{ onAuthSuccess: (u: User) => void }> = ({ onAuthSuccess }) => {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getConfig().then((c) => {
      setConfig(c);
      if (c.needs_setup) setIsRegister(true);
    }).catch(() => {});
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = isRegister
        ? await api.register({ email: email.trim().toLowerCase(), username: username.trim(), password })
        : await api.login({ username_or_email: username.trim(), password });
      setStoredToken(res.access_token);
      onAuthSuccess(res.user);
    } catch (err: any) {
      setError(err.message || 'Something went wrong');
    } finally {
      setLoading(false);
    }
  };

  const canRegister = config?.allow_registration ?? true;

  return (
    <div className="min-h-[100svh] bg-[#0d1117] flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center mb-6">
          <div className="w-12 h-12 rounded-2xl bg-accent-600 flex items-center justify-center font-bold text-white text-lg font-mono shadow-lg shadow-accent-900/40">
            {(config?.workspace_name || 'W').charAt(0)}
          </div>
          <h1 className="mt-3 text-lg font-bold text-white">{config?.workspace_name || 'WANDOS'}</h1>
          <p className="text-xs text-slate-400">Tasks, prints and files for the team</p>
        </div>

        <div className="bg-[#161a1d] border border-[#22272b] rounded-2xl p-6 shadow-xl shadow-black/40">
          {config?.needs_setup && (
            <div className="mb-4 p-3 rounded-xl bg-accent-500/10 border border-accent-500/20 text-xs text-accent-200 flex gap-2">
              <Sparkles className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Welcome! The first account you create becomes the workspace admin.</span>
            </div>
          )}
          <h2 className="font-semibold text-sm text-white mb-4">{isRegister ? 'Create your account' : 'Sign in'}</h2>
          {error && (
            <div role="alert" className="mb-4 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-300">
              {error}
            </div>
          )}
          <form onSubmit={submit} className="space-y-3">
            {isRegister && (
              <label className="block">
                <span className="block text-xs font-medium text-slate-400 mb-1">Email</span>
                <span className="relative block">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={input} placeholder="you@domain.com" />
                </span>
              </label>
            )}
            <label className="block">
              <span className="block text-xs font-medium text-slate-400 mb-1">{isRegister ? 'Username' : 'Email or username'}</span>
              <span className="relative block">
                <UserIcon className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input required autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} className={input} />
              </span>
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-slate-400 mb-1">Password</span>
              <span className="relative block">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input type="password" required minLength={isRegister ? 8 : undefined} autoComplete={isRegister ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} className={input} />
              </span>
              {isRegister && <span className="block text-xs text-slate-500 mt-1">At least 8 characters.</span>}
            </label>
            <button type="submit" disabled={loading} className="w-full bg-accent-600 hover:bg-accent-500 disabled:opacity-50 text-white font-semibold text-sm py-2.5 rounded-xl transition-transform active:scale-[0.98] mt-1">
              {loading ? 'Please wait…' : isRegister ? 'Create account' : 'Sign in'}
            </button>
          </form>
          {!config?.needs_setup && (
            <div className="mt-4 pt-3 border-t border-[#22272b] text-center text-xs">
              {canRegister ? (
                <button type="button" onClick={() => { setIsRegister(!isRegister); setError(null); }} className="text-accent-400 hover:text-accent-300 font-medium">
                  {isRegister ? 'Already have an account? Sign in' : 'New here? Create an account'}
                </button>
              ) : (
                <span className="text-slate-500">Need an account? Ask your admin to add you.</span>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
