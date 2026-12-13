import React, { useCallback, useEffect, useState } from 'react';
import {
  Users, LayoutDashboard, FolderKanban, Settings, DatabaseBackup, ScrollText, UserPlus, KeyRound,
  Trash2, Copy, Download, Lock, Globe2, X, FlaskConical, Palette, Sun, Moon,
} from 'lucide-react';
import { api } from '../services/api';
import { fetchWithCache, readCache, useCachedQuery, writeCache } from '../services/cache';
import { prefetchAdmin } from '../services/prefetch';
import { AdminStats, AuditEntry, BackupInfo, DemoStatus, Project, ProjectRole, User, WorkspaceRole, WorkspaceSettings } from '../types';
import { useApp, displayName } from '../context/AppContext';
import { useTheme } from '../context/ThemeContext';
import { THEMES } from '../lib/themes';
import { Avatar, isOnlineRecently } from '../components/Avatar';
import { ConfirmModal } from '../components/ConfirmModal';
import { SelectMenu } from '../components/CustomControls';
import { ThemePickerModal } from '../components/ThemePickerModal';
import { Spinner } from '../components/hub/ui';

type Tab = 'overview' | 'users' | 'projects' | 'settings' | 'backups' | 'audit';
const TABS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'users', label: 'People', icon: Users },
  { id: 'projects', label: 'Projects & access', icon: FolderKanban },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'backups', label: 'Backups', icon: DatabaseBackup },
  { id: 'audit', label: 'Activity log', icon: ScrollText },
];

const card = 'bg-[#161a1d] border border-[#22272b] rounded-2xl';
const inputCls = 'bg-[#101214] border border-[#2d343b] rounded-lg px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-accent-500';
const btn = 'inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg transition-colors disabled:opacity-40';

function timeAgo(iso?: string | null) {
  if (!iso) return 'never';
  const t = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : iso + 'Z').getTime();
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

const ROLE_HELP: Record<WorkspaceRole, string> = {
  admin: 'Everything, including this panel',
  member: 'Create projects, edit tasks they can access',
  viewer: 'Read and comment only',
};

export const AdminPage: React.FC = () => {
  const [tab, setTab] = useState<Tab>('overview');
  useEffect(() => {
    prefetchAdmin();
  }, []);
  return (
    <main className="flex-1 w-full max-w-[1920px] mx-auto px-3 sm:px-6 py-4 pb-24">
      <h1 className="text-base font-bold text-white mb-3">Admin</h1>
      <div className="flex gap-1 overflow-x-auto scrollbar-none mb-4 border-b border-[#22272b]" role="tablist">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            onMouseEnter={() => prefetchAdmin(id)}
            onFocus={() => prefetchAdmin(id)}
            onTouchStart={() => prefetchAdmin(id)}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium whitespace-nowrap border-b-2 -mb-px ${
              tab === id ? 'border-accent-500 text-white' : 'border-transparent text-slate-400 hover:text-slate-200'}`}>
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>
      {tab === 'overview' && <Overview onGo={setTab} />}
      {tab === 'users' && <PeopleTab />}
      {tab === 'projects' && <ProjectsTab />}
      {tab === 'settings' && <SettingsTab />}
      {tab === 'backups' && <BackupsTab />}
      {tab === 'audit' && <AuditTab />}
    </main>
  );
};

// ---------------- Overview ----------------
const Overview: React.FC<{ onGo: (t: Tab) => void }> = ({ onGo }) => {
  const { data: stats } = useCachedQuery<AdminStats>('admin:stats', () => api.admin.stats(), { staleMs: 10_000, label: 'Updating admin stats…' });
  const { data: auditData } = useCachedQuery<AuditEntry[]>('admin:audit:8', () => api.admin.audit(8), { staleMs: 10_000 });
  const audit = auditData ?? [];
  const { users } = useApp();
  const tiles = stats ? [
    { label: 'Active people', value: stats.active_users, sub: `${stats.seen_this_week} seen this week`, go: 'users' as Tab },
    { label: 'Open tasks', value: stats.open_tasks, sub: `${stats.tasks} total`, go: undefined },
    { label: 'Done this week', value: stats.completed_this_week, sub: 'completed tasks', go: undefined },
    { label: 'Projects', value: stats.projects, sub: `${stats.admins} admin${stats.admins === 1 ? '' : 's'}`, go: 'projects' as Tab },
  ] : [];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {!stats ? (
          Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className={`${card} p-4 space-y-2 animate-pulse`}>
              <div className="h-3 w-20 rounded bg-[#1e2328]" />
              <div className="h-7 w-14 rounded bg-[#1e2328]" />
              <div className="h-3 w-24 rounded bg-[#1e2328]" />
            </div>
          ))
        ) : tiles.map((t) => (
          <button key={t.label} onClick={() => t.go && onGo(t.go)} className={`${card} p-4 text-left ${t.go ? 'hover:border-slate-600' : 'cursor-default'}`}>
            <p className="text-xs text-slate-400">{t.label}</p>
            <p className="text-2xl font-bold text-white tabular-nums mt-1">{t.value}</p>
            <p className="text-xs text-slate-500 mt-0.5">{t.sub}</p>
          </button>
        ))}
      </div>
      <div className="grid lg:grid-cols-2 gap-3">
        <div className={`${card} p-4`}>
          <h2 className="text-xs font-semibold text-slate-300 mb-3">Who's around</h2>
          <ul className="space-y-2">
            {users.map((u) => (
              <li key={u.id} className="flex items-center gap-2.5">
                <Avatar user={u} size="sm" showPresence />
                <span className="text-xs text-slate-200 flex-1 truncate">{displayName(u)}
                  {u.status_text && <span className="text-slate-500"> · {u.status_text}</span>}</span>
                <span className="text-xs text-slate-500">{isOnlineRecently(u) ? 'online' : timeAgo(u.last_seen_at)}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className={`${card} p-4`}>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-semibold text-slate-300">Recent admin activity</h2>
            <button onClick={() => onGo('audit')} className="text-xs text-accent-400 hover:text-accent-300">See all</button>
          </div>
          <AuditList entries={audit} />
        </div>
      </div>
    </div>
  );
};

// ---------------- People ----------------
const PeopleTab: React.FC = () => {
  const { user: me, refreshUsers } = useApp();
  const { data: usersData, setData: setUsersData, error, setError, validating } =
    useCachedQuery<User[]>('admin:users', () => api.admin.users(), { staleMs: 12_000, label: 'Updating people…' });
  const users = usersData ?? [];
  const setUsers = (updater: User[] | ((prev: User[]) => User[])) => {
    if (typeof updater === 'function') setUsersData((prev) => updater(prev ?? []));
    else setUsersData(updater);
  };
  const [showAdd, setShowAdd] = useState(false);
  const [secret, setSecret] = useState<{ who: string; password: string } | null>(null);
  const [toDelete, setToDelete] = useState<User | null>(null);
  const [filter, setFilter] = useState('');

  const update = async (u: User, data: Parameters<typeof api.admin.updateUser>[1]) => {
    setError(null);
    try {
      const updated = await api.admin.updateUser(u.id, data);
      setUsers((list) => list.map((x) => (x.id === u.id ? updated : x)));
      refreshUsers();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const reset = async (u: User) => {
    try {
      const r = await api.admin.resetPassword(u.id);
      setSecret({ who: displayName(u), password: r.temporary_password });
    } catch (e: any) { setError(e.message); }
  };

  const shown = users.filter((u) => `${u.username} ${u.display_name || ''} ${u.email}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find someone" className={`${inputCls} w-56`} aria-label="Filter people" />
        {validating && <Spinner className="w-3.5 h-3.5 text-accent-400" />}
        <div className="flex-1" />
        <button onClick={() => setShowAdd(true)} className={`${btn} bg-accent-600 hover:bg-accent-500 text-white`}><UserPlus className="w-3.5 h-3.5" /> Add person</button>
      </div>
      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
      {secret && <SecretBanner who={secret.who} password={secret.password} onClose={() => setSecret(null)} />}

      <div className={`${card} overflow-x-auto`}>
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-xs text-slate-500 border-b border-[#22272b]">
              <th className="px-4 py-2.5 font-medium">Person</th>
              <th className="px-3 py-2.5 font-medium">Role</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
              <th className="px-3 py-2.5 font-medium">Last seen</th>
              <th className="px-3 py-2.5 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((u) => (
              <tr key={u.id} className={`border-b border-[#22272b] last:border-0 ${u.is_active ? '' : 'opacity-50'}`}>
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <Avatar user={u} size="md" showPresence />
                    <div className="min-w-0">
                      <p className="text-slate-100 font-medium truncate">{displayName(u)} {u.id === me?.id && <span className="text-slate-500 font-normal">(you)</span>}</p>
                      <p className="text-xs text-slate-500 truncate">@{u.username} · {u.email}</p>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  <div className="w-28">
                    <SelectMenu
                      compact
                      title={`Role for ${u.username}`}
                      ariaLabel={`Role for ${u.username}`}
                      value={u.role}
                      onChange={(v) => update(u, { role: v as WorkspaceRole })}
                      options={[
                        { value: 'admin', label: 'Admin', hint: ROLE_HELP.admin },
                        { value: 'member', label: 'Member', hint: ROLE_HELP.member },
                        { value: 'viewer', label: 'Viewer', hint: ROLE_HELP.viewer },
                      ]}
                    />
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  <button onClick={() => update(u, { is_active: !u.is_active })} disabled={u.id === me?.id}
                    className={`text-xs px-2 py-0.5 rounded-full border ${u.is_active ? 'text-emerald-300 border-emerald-800/50 bg-emerald-950/40' : 'text-slate-400 border-slate-700'}`}>
                    {u.is_active ? 'Active' : 'Disabled'}
                  </button>
                </td>
                <td className="px-3 py-2.5 text-slate-400">{isOnlineRecently(u) ? <span className="text-emerald-400">online</span> : timeAgo(u.last_seen_at)}</td>
                <td className="px-3 py-2.5">
                  <div className="flex justify-end gap-1">
                    <button onClick={() => reset(u)} className={`${btn} text-slate-300 hover:bg-[#22272b]`} title="Reset password"><KeyRound className="w-3.5 h-3.5" /><span className="hidden md:inline">Reset password</span></button>
                    <button onClick={() => setToDelete(u)} disabled={u.id === me?.id} className={`${btn} text-rose-400 hover:bg-rose-950/40`} title="Delete"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        Admin: {ROLE_HELP.admin}. Member: {ROLE_HELP.member}. Viewer: {ROLE_HELP.viewer}. Disabling someone signs them out everywhere and keeps their work.
      </p>

      {showAdd && <AddPersonModal onClose={() => setShowAdd(false)} onCreated={(u, pw) => {
        setUsers((l) => [...l, u]);
        refreshUsers();
        if (pw) setSecret({ who: displayName(u), password: pw });
      }} />}
      <ConfirmModal
        isOpen={Boolean(toDelete)}
        title={`Delete ${toDelete ? displayName(toDelete) : ''}?`}
        message="This can't be undone. Their tasks and projects move to you. Disabling the account instead keeps everything as it is."
        confirmLabel="Delete permanently"
        onCancel={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return;
          try { await api.admin.deleteUser(toDelete.id); setUsers((l) => l.filter((x) => x.id !== toDelete.id)); refreshUsers(); }
          catch (e: any) { setError(e.message); }
          setToDelete(null);
        }}
      />
    </div>
  );
};

const SecretBanner: React.FC<{ who: string; password: string; onClose: () => void }> = ({ who, password, onClose }) => {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-100">
      <KeyRound className="w-4 h-4 shrink-0" />
      <span className="flex-1">Temporary password for <b>{who}</b>: <code className="font-mono bg-black/30 px-1.5 py-0.5 rounded">{password}</code>. It's shown once; share it privately and ask them to change it in their profile.</span>
      <button onClick={() => { navigator.clipboard?.writeText(password); setCopied(true); }} className={`${btn} bg-amber-500/20 hover:bg-amber-500/30`}><Copy className="w-3.5 h-3.5" />{copied ? 'Copied' : 'Copy'}</button>
      <button onClick={onClose} aria-label="Dismiss" className="p-1 hover:bg-amber-500/20 rounded"><X className="w-3.5 h-3.5" /></button>
    </div>
  );
};

const AddPersonModal: React.FC<{ onClose: () => void; onCreated: (u: User, pw: string | null) => void }> = ({ onClose, onCreated }) => {
  const [form, setForm] = useState({ email: '', username: '', display_name: '', role: 'member' as WorkspaceRole, password: '' });
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const r = await api.admin.createUser({ ...form, password: form.password || undefined });
      onCreated(r.user, r.temporary_password);
      onClose();
    } catch (err: any) { setError(err.message); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 sm:p-4 anim-fade" onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className={`${card} w-full sm:max-w-sm rounded-b-none sm:rounded-xl p-5 pb-safe space-y-3 anim-sheet`}>
        <h2 className="text-sm font-bold text-white">Add a person</h2>
        {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
        <input required type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={`${inputCls} w-full`} />
        <input required placeholder="Username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className={`${inputCls} w-full`} />
        <input placeholder="Display name (optional)" value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} className={`${inputCls} w-full`} />
        <SelectMenu
          title="Workspace role"
          value={form.role}
          onChange={(v) => setForm({ ...form, role: v as WorkspaceRole })}
          options={[
            { value: 'member', label: 'Member', hint: ROLE_HELP.member },
            { value: 'viewer', label: 'Viewer', hint: ROLE_HELP.viewer },
            { value: 'admin', label: 'Admin', hint: ROLE_HELP.admin },
          ]}
        />
        <input type="password" minLength={8} placeholder="Password (leave empty to generate one)" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={`${inputCls} w-full`} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={`${btn} text-slate-300 hover:bg-[#22272b]`}>Cancel</button>
          <button type="submit" className={`${btn} bg-accent-600 hover:bg-accent-500 text-white`}>Create</button>
        </div>
      </form>
    </div>
  );
};

// ---------------- Projects & access ----------------
const ProjectsTab: React.FC = () => {
  const { users, usersById } = useApp();
  const { data: projectsData, setData: setProjectsData, error, setError, validating } =
    useCachedQuery<Project[]>('admin:projects', () => api.admin.projects(), { staleMs: 12_000, label: 'Updating projects…' });
  const projects = projectsData ?? [];
  const [open, setOpen] = useState<number | null>(null);

  const replace = (p: Project) => setProjectsData((l) => (l ?? []).map((x) => (x.id === p.id ? { ...p, my_role: 'owner' } : x)));
  const run = async (fn: () => Promise<Project>) => {
    setError(null);
    try { replace(await fn()); } catch (e: any) { setError(e.message); }
  };

  return (
    <div className="space-y-2">
      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
      <div className="flex items-center gap-2">
        <p className="text-xs text-slate-500 flex-1">Team projects are open to everyone (members can edit, viewers can read). Private projects are only visible to the people listed and to admins.</p>
        {validating && <Spinner className="w-3.5 h-3.5 text-accent-400" />}
      </div>
      {projects.map((p) => {
        const owner = p.owner_id ? usersById.get(p.owner_id) : undefined;
        const memberIds = new Set((p.members || []).map((m) => m.user_id));
        return (
          <div key={p.id} className={card}>
            <button onClick={() => setOpen(open === p.id ? null : p.id)} className="w-full flex items-center gap-3 px-4 py-3 text-left">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
              <span className="text-sm text-slate-100 font-medium flex-1 truncate">{p.name}{p.is_archived && <span className="text-slate-500 text-xs"> (archived)</span>}</span>
              <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border ${p.visibility === 'private' ? 'text-amber-300 border-amber-800/50' : 'text-accent-300 border-accent-800/50'}`}>
                {p.visibility === 'private' ? <Lock className="w-3 h-3" /> : <Globe2 className="w-3 h-3" />}{p.visibility === 'private' ? 'Private' : 'Team'}
              </span>
              <span className="text-xs text-slate-500 w-20 text-right">{p.task_count} open</span>
              <span className="hidden sm:flex items-center gap-1 text-xs text-slate-400 w-32 truncate"><Avatar user={owner} size="xs" />{displayName(owner)}</span>
            </button>
            {open === p.id && (
              <div className="px-4 pb-4 pt-1 border-t border-[#22272b] space-y-3">
                <div className="flex flex-wrap gap-2 pt-3">
                  <button onClick={() => run(() => api.updateProject(p.id, { visibility: p.visibility === 'private' ? 'team' : 'private' }))} className={`${btn} bg-[#22272b] text-slate-200 hover:bg-[#2d343b]`}>
                    Make {p.visibility === 'private' ? 'team-wide' : 'private'}
                  </button>
                  <button onClick={() => run(() => api.updateProject(p.id, { is_archived: !p.is_archived }))} className={`${btn} bg-[#22272b] text-slate-200 hover:bg-[#2d343b]`}>
                    {p.is_archived ? 'Unarchive' : 'Archive'}
                  </button>
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-400 mb-2">Members</p>
                  <ul className="space-y-1.5">
                    {(p.members || []).map((m) => {
                      const u = usersById.get(m.user_id);
                      return (
                        <li key={m.user_id} className="flex items-center gap-2">
                          <Avatar user={u} size="sm" />
                          <span className="text-xs text-slate-200 flex-1">{displayName(u)}</span>
                          <div className="w-28">
                            <SelectMenu
                              compact
                              title="Project role"
                              ariaLabel="Project role"
                              value={m.role}
                              onChange={(v) => run(() => api.setProjectMember(p.id, m.user_id, v as ProjectRole))}
                              options={[
                                { value: 'owner', label: 'Owner' },
                                { value: 'editor', label: 'Editor' },
                                { value: 'viewer', label: 'Viewer' },
                              ]}
                            />
                          </div>
                          <button onClick={() => run(() => api.removeProjectMember(p.id, m.user_id))} className="p-1 text-slate-500 hover:text-rose-400" aria-label="Remove member"><X className="w-3.5 h-3.5" /></button>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="mt-2 max-w-xs">
                    <SelectMenu
                      compact
                      title="Add member"
                      ariaLabel="Add member"
                      placeholder="+ Add member…"
                      value=""
                      onChange={(v) => v && run(() => api.setProjectMember(p.id, Number(v), 'editor'))}
                      options={users
                        .filter((u) => !memberIds.has(u.id))
                        .map((u) => ({ value: String(u.id), label: `${u.avatar_emoji} ${displayName(u)}` }))}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

// ---------------- Settings ----------------
const SettingsTab: React.FC = () => {
  const { workspaceName, setWorkspaceName, demoMode, applyModeSwitch } = useApp();
  const { themeId, theme, mode, setTheme, toggleLightDark } = useTheme();
  const [themesOpen, setThemesOpen] = useState(false);
  const qSettings = useCachedQuery<WorkspaceSettings>('admin:settings', () => api.admin.settings(), { staleMs: 12_000, label: 'Loading settings…' });
  const qDemo = useCachedQuery<DemoStatus>('admin:demo-status', () => api.admin.demoStatus(), { staleMs: 10_000 });
  const [draft, setDraft] = useState<WorkspaceSettings | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoMsg, setDemoMsg] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (qSettings.data) setDraft(qSettings.data);
  }, [qSettings.data]);

  const s: WorkspaceSettings = draft || qSettings.data || {
    workspace_name: workspaceName || 'WANDOS',
    allow_registration: true,
    default_role: 'member',
    demo_mode: demoMode,
  };
  const setS = (next: WorkspaceSettings) => setDraft(next);
  const settingsReady = Boolean(draft || qSettings.data);
  const demoInfo = qDemo.data ?? null;

  const save = async () => {
    if (!settingsReady) return;
    const r = await api.admin.saveSettings(s);
    writeCache('admin:settings', r);
    qSettings.setData(r);
    setDraft(r);
    setWorkspaceName(r.workspace_name);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const runDemoAction = async (fn: () => Promise<DemoStatus>, msg: string) => {
    setDemoBusy(true);
    setDemoMsg(null);
    try {
      const res = await fn();
      writeCache('admin:demo-status', res);
      qDemo.setData(res);
      await applyModeSwitch(res.demo_mode);
      setDemoMsg(msg);
    } catch (e: any) {
      setDemoMsg(e.message);
    } finally {
      setDemoBusy(false);
    }
  };

  const totalDemoRows = demoInfo
    ? Object.values(demoInfo.counts || {}).reduce((a, b) => a + b, 0)
    : null;

  return (
    <div className="space-y-4 max-w-xl">
      <div className={`${card} p-5 space-y-4`}>
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-white">Workspace settings</h3>
          {(qSettings.validating || !settingsReady) && (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
              <Spinner className="w-3 h-3 text-accent-400" /> Syncing…
            </span>
          )}
        </div>
        <label className="block">
          <span className="block text-xs font-medium text-slate-300 mb-1">Workspace name</span>
          <input value={s.workspace_name} disabled={!settingsReady} onChange={(e) => setS({ ...s, workspace_name: e.target.value })} className={`${inputCls} w-full disabled:opacity-60`} />
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" disabled={!settingsReady} checked={s.allow_registration} onChange={(e) => setS({ ...s, allow_registration: e.target.checked })} className="mt-0.5 accent-accent-500" />
          <span>
            <span className="block text-xs font-medium text-slate-300">Anyone with the link can sign up</span>
            <span className="block text-xs text-slate-500">Turn this off once your team is in, then add people from the People tab.</span>
          </span>
        </label>
        <div className="block max-w-xs">
          <span className="block text-xs font-medium text-slate-300 mb-1">Role for people who sign up themselves</span>
          <SelectMenu
            title="Default signup role"
            value={s.default_role}
            onChange={(v) => setS({ ...s, default_role: v as 'member' | 'viewer' })}
            options={[
              { value: 'member', label: 'Member' },
              { value: 'viewer', label: 'Viewer' },
            ]}
          />
        </div>
        <div className="flex items-center gap-3 justify-end">
          {saved && <span className="text-xs text-emerald-400">Saved</span>}
          <button disabled={!settingsReady} onClick={save} className={`${btn} bg-accent-600 hover:bg-accent-500 text-white`}>Save settings</button>
        </div>
      </div>

      {/* Appearance & VS Code Eye-Care Themes */}
      <div className={`${card} p-5 space-y-3`}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-accent-400" />
            <div>
              <h3 className="text-xs font-semibold text-white">Theme &amp; Eye-Care Palettes</h3>
              <p className="text-[11px] text-slate-400">
                Active: <b className="text-slate-200">{theme.name}</b> ({mode === 'dark' ? 'Dark' : 'Light'})
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleLightDark}
              className={`${btn} bg-[#101214] border border-[#2d343b] hover:border-slate-500 text-slate-200`}
            >
              {mode === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-accent-400" />}
              {mode === 'dark' ? 'Light mode' : 'Dark mode'}
            </button>
            <button
              type="button"
              onClick={() => setThemesOpen(true)}
              className={`${btn} bg-[#22272b] hover:bg-[#2d343b] text-slate-200`}
            >
              All {THEMES.length} palettes
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {THEMES.slice(0, 6).concat(THEMES.filter((t) => t.mode === 'light').slice(0, 3)).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTheme(t.id)}
              className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left text-xs transition-colors ${
                themeId === t.id
                  ? 'border-accent-500 bg-[#22272b] text-white'
                  : 'border-[#22272b] bg-[#101214] text-slate-300 hover:border-slate-500'
              }`}
            >
              <span
                className="w-4 h-4 rounded-md border shrink-0 flex items-center justify-center"
                style={{ backgroundColor: t.palette.canvas, borderColor: t.palette.border }}
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: t.palette.accent }} />
              </span>
              <span className="truncate font-medium">{t.name}</span>
            </button>
          ))}
        </div>
        <ThemePickerModal isOpen={themesOpen} onClose={() => setThemesOpen(false)} />
      </div>

      {/* Demo Mode vs Real Mode Control Panel */}
      <div className={`${card} p-5 space-y-3`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-amber-400" />
            <div>
              <h3 className="text-xs font-semibold text-white">Demo Mode vs Real Mode</h3>
              <p className="text-[11px] text-slate-400">
                Keep sample/seeded data isolated inside Demo Mode so Real Mode starts clean from zero.
              </p>
            </div>
          </div>
          <span
            className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border shrink-0 ${
              demoMode
                ? 'text-amber-300 border-amber-500/40 bg-amber-950/40'
                : 'text-emerald-300 border-emerald-500/40 bg-emerald-950/40'
            }`}
          >
            {demoMode ? 'Demo Active' : 'Real Mode'}
          </span>
        </div>

        <p className="text-xs text-slate-400">
          Demo dataset currently holds{' '}
          <span className="text-slate-200 font-semibold tabular-nums">
            {totalDemoRows === null ? '…' : totalDemoRows}
          </span>{' '}
          sample items. Switching modes preserves both Real and Demo data separately (printers and user accounts stay active in both).
        </p>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={demoBusy}
            onClick={() =>
              runDemoAction(
                () => api.admin.toggleDemo(!demoMode, true),
                !demoMode ? 'Switched to Demo Mode.' : 'Switched to Real Mode.'
              )
            }
            className={`${btn} bg-accent-600 hover:bg-accent-500 text-white`}
          >
            {demoMode ? 'Switch to Real Mode' : 'Switch to Demo Mode'}
          </button>

          <button
            type="button"
            disabled={demoBusy}
            onClick={() => {
              if (
                window.confirm(
                  'Move all existing starter projects, tasks, presets, procedures, spools, planner items, and manual logs into Demo Mode and start Real Mode from zero? (Your configured Printers and synced Bambu Cloud print logs stay in Real Mode.)'
                )
              ) {
                runDemoAction(
                  () => api.admin.moveExistingToDemo(),
                  'Moved existing starter items into Demo Mode — Real Mode is now clean from zero.'
                );
              }
            }}
            className={`${btn} bg-[#22272b] hover:bg-[#2d343b] text-slate-200`}
          >
            Move starter items to Demo &amp; start from zero
          </button>

          <button
            type="button"
            disabled={demoBusy}
            onClick={() => runDemoAction(() => api.admin.seedDemo(), 'Demo sample dataset ready.')}
            className={`${btn} bg-[#101214] border border-[#2d343b] hover:border-slate-500 text-slate-300`}
          >
            Seed sample Demo data
          </button>

          {(totalDemoRows === null || totalDemoRows > 0) && (
            <button
              type="button"
              disabled={demoBusy}
              onClick={() => {
                if (window.confirm('Delete all Demo Mode items permanently? Real Mode data will not be touched.')) {
                  runDemoAction(() => api.admin.clearDemo(), 'Cleared all Demo Mode items.');
                }
              }}
              className={`${btn} text-rose-400 hover:bg-rose-950/40`}
            >
              Clear Demo data
            </button>
          )}
        </div>

        {demoMsg && <p className="text-xs text-accent-300">{demoMsg}</p>}
      </div>
    </div>
  );
};

// ---------------- Backups ----------------
const BackupsTab: React.FC = () => {
  const { data: listData, error, setError, isInitialLoading, validating, refresh } =
    useCachedQuery<BackupInfo[]>('admin:backups', () => api.admin.backups(), { staleMs: 15_000, label: 'Loading backups…' });
  const list = listData ?? [];
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-3 max-w-2xl">
      <div className="flex items-center gap-3">
        <p className="text-xs text-slate-400 flex-1">A backup is one zip with the database and every uploaded file. The last 14 are kept on the server in <code className="text-slate-300">data/backups</code>.</p>
        {validating && <Spinner className="w-3.5 h-3.5 text-accent-400" />}
        <button disabled={busy} onClick={async () => { setBusy(true); setError(null); try { await api.admin.createBackup(); await refresh(true); } catch (e: any) { setError(e.message); } setBusy(false); }}
          className={`${btn} bg-accent-600 hover:bg-accent-500 text-white`}><DatabaseBackup className="w-3.5 h-3.5" />{busy ? 'Working…' : 'Back up now'}</button>
      </div>
      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
      <ul className={`${card} divide-y divide-[#22272b]`}>
        {isInitialLoading && list.length === 0 && <li className="p-4 text-xs text-slate-500">Loading backups…</li>}
        {!isInitialLoading && list.length === 0 && <li className="p-4 text-xs text-slate-500">No backups yet.</li>}
        {list.map((b) => (
          <li key={b.name} className="flex items-center gap-3 px-4 py-2.5 text-xs">
            <span className="flex-1 font-mono text-slate-200 truncate">{b.name}</span>
            <span className="text-slate-500 tabular-nums">{(b.size / 1024 / 1024).toFixed(2)} MB</span>
            <span className="text-slate-500 w-20 text-right">{timeAgo(b.created_at)}</span>
            <button onClick={() => api.admin.downloadBackup(b.name)} className={`${btn} text-slate-300 hover:bg-[#22272b]`}><Download className="w-3.5 h-3.5" /></button>
          </li>
        ))}
      </ul>
    </div>
  );
};

// ---------------- Audit ----------------
const AUDIT_PREFIXES: { id: string; label: string }[] = [
  { id: '', label: 'All' },
  { id: 'task.', label: 'Tasks' },
  { id: 'plan.', label: 'Planner' },
  { id: 'filament.', label: 'Filaments' },
  { id: 'print_log.', label: 'Print log' },
  { id: 'profile.', label: 'Presets' },
  { id: 'procedure.', label: 'Procedures' },
  { id: 'library.', label: 'Library' },
  { id: 'project.', label: 'Projects' },
  { id: 'user.', label: 'Users' },
  { id: 'admin.', label: 'Admin' },
];

const AuditTab: React.FC = () => {
  const { users } = useApp();
  const [entries, setEntries] = useState<AuditEntry[]>(() => readCache<AuditEntry[]>('admin:audit:default')?.data ?? []);
  const [prefix, setPrefix] = useState('');
  const [actorId, setActorId] = useState<string>('');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(() => readCache('admin:audit:default') === undefined);

  const load = useCallback(() => {
    const isDefault = !prefix && !actorId && !q.trim();
    const key = isDefault ? 'admin:audit:default' : `admin:audit:${prefix}:${actorId}:${q.trim()}`;
    const cached = readCache<AuditEntry[]>(key);
    if (cached) setEntries(cached.data);
    setLoading(true);
    fetchWithCache(
      key,
      () =>
        api.admin.audit(400, {
          prefix: prefix || undefined,
          actor_id: actorId ? Number(actorId) : undefined,
          q: q.trim() || undefined,
        }),
      { staleMs: 6_000, force: true, background: entries.length > 0 || Boolean(cached), label: 'Refreshing activity log…' }
    )
      .then(setEntries)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [prefix, actorId, q]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const delay = q.trim() ? 180 : 0;
    const t = window.setTimeout(load, delay);
    return () => window.clearTimeout(t);
  }, [load, q]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 overflow-x-auto scrollbar-none pb-0.5">
          {AUDIT_PREFIXES.map((p) => (
            <button
              key={p.id || 'all'}
              type="button"
              onClick={() => setPrefix(p.id)}
              className={`px-2.5 h-7 rounded-lg text-xs whitespace-nowrap border transition-colors ${
                prefix === p.id
                  ? 'border-accent-500/60 bg-accent-950/30 text-white'
                  : 'border-[#22272b] bg-[#161a1d] text-slate-400 hover:text-slate-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex-1" />
        <div className="w-44">
          <SelectMenu
            compact
            title="Filter by person"
            value={actorId}
            onChange={setActorId}
            options={[
              { value: '', label: 'Everyone' },
              ...users.map((u) => ({ value: String(u.id), label: displayName(u) })),
            ]}
          />
        </div>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search trace, details…"
          className={`${inputCls} !w-48`}
        />
        <button type="button" onClick={load} className={`${btn} bg-[#22272b] hover:bg-[#2d343b] text-slate-200`}>
          {loading && <Spinner className="w-3 h-3 text-accent-400" />}
          Refresh
        </button>
      </div>

      <div className={`${card} p-4`}>
        {loading && entries.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">Loading trace…</p>
        ) : (
          <AuditList entries={entries} detailed />
        )}
      </div>
    </div>
  );
};

const ACTION_LABEL: Record<string, string> = {
  'user.register': 'signed up',
  'user.login': 'signed in',
  'user.profile_update': 'updated profile',
  'user.password_change': 'changed password',
  'admin.user_create': 'added a person',
  'admin.user_update': 'updated a person',
  'admin.user_delete': 'deleted a person',
  'admin.password_reset': 'reset a password',
  'admin.settings': 'changed settings',
  'admin.demo_mode': 'toggled Demo Mode',
  'admin.demo_seed': 'seeded Demo data',
  'admin.demo_move_existing': 'moved starter data to Demo',
  'admin.demo_clear': 'cleared Demo data',
  'admin.backup': 'made a backup',
  'project.create': 'created project',
  'project.update': 'updated project',
  'project.delete': 'deleted project',
  'project.member_set': 'changed project access',
  'project.member_remove': 'removed project member',
  'task.create': 'created task',
  'task.update': 'updated task',
  'task.toggle': 'toggled task completion',
  'task.comment': 'commented on task',
  'task.delete': 'deleted task',
  'plan.create': 'planned print',
  'plan.batch_create': 'batch-imported prints',
  'plan.update': 'updated planned print',
  'plan.reorder': 'reordered/moved print',
  'plan.delete': 'deleted planned print',
  'filament.create': 'added spool',
  'filament.update': 'updated spool',
  'filament.delete': 'deleted spool',
  'filament.sync_ams': 'synced spools from AMS',
  'print_log.create': 'logged print',
  'print_log.update': 'updated print log',
  'print_log.delete': 'deleted print log',
  'print_log.sync': 'synced Bambu history',
  'print_log.clear_manual': 'cleared manual logs',
  'profile.create': 'created preset',
  'profile.update': 'updated preset',
  'profile.duplicate': 'duplicated preset',
  'profile.delete': 'deleted preset',
  'procedure.create': 'created procedure',
  'procedure.update': 'updated procedure',
  'procedure.delete': 'deleted procedure',
  'printer.create': 'added printer',
  'printer.update': 'updated printer',
  'printer.delete': 'deleted printer',
  'library.create': 'added library file',
  'library.update': 'updated library file',
  'library.version_upload': 'uploaded new version',
  'library.version_restore': 'restored file version',
  'library.delete': 'deleted library file',
};

const AuditList: React.FC<{ entries: AuditEntry[]; detailed?: boolean }> = ({ entries, detailed = false }) => {
  const { usersById } = useApp();
  if (entries.length === 0) return <p className="text-xs text-slate-500">Nothing recorded yet.</p>;
  return (
    <ul className="divide-y divide-[#22272b]">
      {entries.map((e) => (
        <li key={e.id} className="flex items-start gap-2.5 py-2.5 first:pt-0 last:pb-0 text-xs">
          <Avatar user={e.actor_id ? usersById.get(e.actor_id) : undefined} size="xs" />
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <b className="text-slate-100 font-semibold">{e.actor_name || 'System'}</b>
              <span className="text-slate-300">{ACTION_LABEL[e.action] || e.action}</span>
              {detailed && (
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#101214] border border-[#22272b] text-slate-400">
                  {e.action}{e.target_id ? ` #${e.target_id}` : ''}
                </span>
              )}
            </div>
            {e.detail && <p className="text-slate-400 mt-0.5 break-words">{e.detail}</p>}
          </div>
          <span
            className="text-[11px] text-slate-500 whitespace-nowrap tabular-nums"
            title={new Date(e.created_at).toLocaleString()}
          >
            {timeAgo(e.created_at)}
          </span>
        </li>
      ))}
    </ul>
  );
};
