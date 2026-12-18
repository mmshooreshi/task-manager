import {
  Task, TaskStatus, Project, User, PublicConfig, LibraryFile, PrintProfile, Procedure, PrintLog, Printer, PrinterStatus, BambuLoginResult, PrintPlanItem, FetchedLinkMeta, FilamentSpool, HubSummary, LinkTarget, AdminStats, AuditEntry, WorkspaceSettings, DemoStatus, BackupInfo, ProjectRole, WorkspaceRole,
} from '../types';

export const API_ORIGIN = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
const API_BASE = `${API_ORIGIN}/api`;

export type AuthResult = { access_token: string; user: User };

export function getStoredToken(): string | null {
  return localStorage.getItem('wandos_token');
}

export function setStoredToken(token: string) {
  localStorage.setItem('wandos_token', token);
}

export function removeStoredToken() {
  localStorage.removeItem('wandos_token');
}

export async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

  if (response.status === 401 && token) {
    removeStoredToken();
    window.dispatchEvent(new CustomEvent('wandos-unauthorized'));
    throw new Error('Unauthorized');
  }

  if (!response.ok) {
    let errMessage = 'Request failed';
    try {
      const errData = await response.json();
      const d = errData.detail;
      if (Array.isArray(d)) {
        // FastAPI validation errors: [{loc: [..., 'email'], msg: '...'}]
        errMessage = d.map((e: any) => `${e.loc?.[e.loc.length - 1] ?? 'field'}: ${String(e.msg).replace(/^value is not a valid /, 'not a valid ')}`).join('; ');
      } else {
        errMessage = d || errData.message || errMessage;
      }
    } catch {}
    throw new Error(errMessage);
  }

  if (response.status === 204) {
    return {} as T;
  }

  return response.json();
}

export const api = {
  // Auth & Profile
  async register(data: { email: string; username: string; password: string }) {
    return request<{ access_token: string; user: User }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async login(data: { username_or_email: string; password: string }) {
    return request<{ access_token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async getConfig() {
    return request<PublicConfig>('/auth/config');
  },

  async changePassword(current_password: string, new_password: string) {
    return request<AuthResult>('/auth/password', {
      method: 'POST',
      body: JSON.stringify({ current_password, new_password }),
    });
  },

  async getMe() {
    return request<User>('/auth/me');
  },

  async updateProfile(data: { avatar_color?: string; avatar_emoji?: string; display_name?: string; status_text?: string }) {
    return request<User>('/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async getUsers() {
    return request<User[]>('/auth/users');
  },

  // Projects
  async getProjects() {
    return request<Project[]>('/projects');
  },

  async createProject(data: Partial<Project>) {
    return request<Project>('/projects', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async updateProject(id: number, data: Partial<Project>) {
    return request<Project>(`/projects/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async deleteProject(id: number) {
    return request<void>(`/projects/${id}`, {
      method: 'DELETE',
    });
  },

  async setProjectMember(projectId: number, user_id: number, role: ProjectRole) {
    return request<Project>(`/projects/${projectId}/members`, {
      method: 'PUT',
      body: JSON.stringify({ user_id, role }),
    });
  },

  async removeProjectMember(projectId: number, userId: number) {
    return request<Project>(`/projects/${projectId}/members/${userId}`, { method: 'DELETE' });
  },

  // Tasks
  async getTasks(params?: { project_id?: number; view?: string; search?: string; assignee_id?: number }) {
    const query = new URLSearchParams();
    if (params?.project_id !== undefined) query.set('project_id', String(params.project_id));
    if (params?.assignee_id !== undefined) query.set('assignee_id', String(params.assignee_id));
    if (params?.view) query.set('view', params.view);
    if (params?.search) query.set('search', params.search);
    const qs = query.toString();
    return request<Task[]>(`/tasks${qs ? `?${qs}` : ''}`);
  },

  async createTask(data: Partial<Task>) {
    return request<Task>('/tasks', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async updateTask(id: number, data: Partial<Task>) {
    return request<Task>(`/tasks/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async reorderTasks(
    items: Array<{ id: number; status?: TaskStatus; is_completed?: boolean; order_index: number }>
  ) {
    return request<Task[]>('/tasks/reorder', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },

  async toggleTask(id: number) {
    return request<Task>(`/tasks/${id}/toggle`, {
      method: 'POST',
    });
  },

  async addComment(taskId: number, text: string) {
    return request<Task>(`/tasks/${taskId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  },

  async deleteTask(id: number) {
    return request<void>(`/tasks/${id}`, {
      method: 'DELETE',
    });
  },

  // Batch Sync for Offline PWA
  async batchSync(payload: {
    created_tasks: Partial<Task>[];
    updated_tasks: Array<{ id: number; [key: string]: any }>;
    deleted_task_ids: number[];
  }) {
    return request<{ tasks: Task[]; projects: Project[]; synced_at: string }>('/tasks/sync', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Admin
  admin: {
    stats: () => request<AdminStats>('/admin/stats'),
    users: () => request<User[]>('/admin/users'),
    createUser: (data: { email: string; username: string; display_name?: string; role: WorkspaceRole; password?: string }) =>
      request<{ user: User; temporary_password: string | null }>('/admin/users', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    updateUser: (id: number, data: Partial<Pick<User, 'display_name' | 'role' | 'is_active' | 'avatar_emoji' | 'avatar_color' | 'email'>>) =>
      request<User>(`/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    resetPassword: (id: number) =>
      request<{ user: User; temporary_password: string }>(`/admin/users/${id}/reset-password`, { method: 'POST' }),
    deleteUser: (id: number) => request<void>(`/admin/users/${id}`, { method: 'DELETE' }),
    settings: () => request<WorkspaceSettings>('/admin/settings'),
    saveSettings: (data: Partial<WorkspaceSettings>) =>
      request<WorkspaceSettings>('/admin/settings', { method: 'PUT', body: JSON.stringify(data) }),
    audit: (limit = 200, params?: { actor_id?: number; prefix?: string; q?: string }) => {
      const qs = new URLSearchParams({ limit: String(limit) });
      if (params?.actor_id) qs.set('actor_id', String(params.actor_id));
      if (params?.prefix) qs.set('prefix', params.prefix);
      if (params?.q) qs.set('q', params.q);
      return request<AuditEntry[]>(`/admin/audit?${qs.toString()}`);
    },
    demoStatus: () => request<DemoStatus>('/admin/demo/status'),
    toggleDemo: (enabled: boolean, seedIfEmpty = true) =>
      request<DemoStatus>('/admin/demo/toggle', {
        method: 'POST',
        body: JSON.stringify({ enabled, seed_if_empty: seedIfEmpty }),
      }),
    seedDemo: () => request<DemoStatus>('/admin/demo/seed', { method: 'POST' }),
    moveExistingToDemo: () => request<DemoStatus & { moved: Record<string, number> }>('/admin/demo/move-existing', { method: 'POST' }),
    clearDemo: () => request<DemoStatus & { deleted: Record<string, number> }>('/admin/demo', { method: 'DELETE' }),
    projects: () => request<Project[]>('/admin/projects'),
    backups: () => request<BackupInfo[]>('/admin/backups'),
    createBackup: () => request<BackupInfo>('/admin/backups', { method: 'POST' }),
    async downloadBackup(name: string) {
      const res = await fetch(`${API_BASE}/admin/backups/${encodeURIComponent(name)}`, {
        headers: { Authorization: `Bearer ${getStoredToken()}` },
      });
      if (!res.ok) throw new Error('Download failed');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      URL.revokeObjectURL(a.href);
    },
  },

  // Print hub
  hub: {
    summary: () => request<HubSummary>('/hub/summary'),
    profiles: (kind?: string) => request<PrintProfile[]>(`/hub/profiles${kind ? `?kind=${kind}` : ''}`),
    saveProfile: (data: Partial<PrintProfile> & { file_ids?: number[] }) =>
      data.id
        ? request<PrintProfile>(`/hub/profiles/${data.id}`, { method: 'PUT', body: JSON.stringify(data) })
        : request<PrintProfile>('/hub/profiles', { method: 'POST', body: JSON.stringify(data) }),
    duplicateProfile: (id: number) => request<PrintProfile>(`/hub/profiles/${id}/duplicate`, { method: 'POST' }),
    deleteProfile: (id: number) => request<void>(`/hub/profiles/${id}`, { method: 'DELETE' }),
    procedures: () => request<Procedure[]>('/hub/procedures'),
    procedure: (id: number) => request<Procedure>(`/hub/procedures/${id}`),
    revision: (id: number, rev: number) => request<{ title: string; body: string; revision: number }>(`/hub/procedures/${id}/revisions/${rev}`),
    saveProcedure: (data: Partial<Procedure> & { file_ids?: number[] }) =>
      data.id
        ? request<Procedure>(`/hub/procedures/${data.id}`, { method: 'PUT', body: JSON.stringify(data) })
        : request<Procedure>('/hub/procedures', { method: 'POST', body: JSON.stringify(data) }),
    deleteProcedure: (id: number) => request<void>(`/hub/procedures/${id}`, { method: 'DELETE' }),
    logs: (params = '') => request<PrintLog[]>(`/hub/logs${params}`),
    logsDelta: (since?: string) =>
      request<{ items: PrintLog[]; ids: number[]; server_time: string }>(
        `/hub/logs/delta${since ? `?since=${encodeURIComponent(since)}` : ''}`
      ),
    bulkLinkLogs: (logIds: number[], planItemId: number | null) =>
      request<PrintLog[]>('/hub/logs/bulk-link', {
        method: 'POST',
        body: JSON.stringify({ log_ids: logIds, plan_item_id: planItemId }),
      }),
    saveLog: (data: Partial<PrintLog> & { file_ids?: number[] }) =>
      data.id
        ? request<PrintLog>(`/hub/logs/${data.id}`, { method: 'PUT', body: JSON.stringify(data) })
        : request<PrintLog>('/hub/logs', { method: 'POST', body: JSON.stringify(data) }),
    deleteLog: (id: number) => request<void>(`/hub/logs/${id}`, { method: 'DELETE' }),
    syncLogs: (limit = 50, full = false) =>
      request<{ created: number; updated: number; skipped?: number; results: any[] }>(
        `/hub/logs/sync?limit=${limit}&full=${full ? 'true' : 'false'}`,
        { method: 'POST' }
      ),
    clearManualLogs: () => request<{ deleted: number }>('/hub/logs/manual', { method: 'DELETE' }),
    printers: () => request<Printer[]>('/hub/printers'),
    savePrinter: (data: Partial<Printer> & { access_code?: string; cloud_token?: string }) =>
      data.id
        ? request<Printer>(`/hub/printers/${data.id}`, { method: 'PUT', body: JSON.stringify(data) })
        : request<Printer>('/hub/printers', { method: 'POST', body: JSON.stringify(data) }),
    deletePrinter: (id: number) => request<void>(`/hub/printers/${id}`, { method: 'DELETE' }),
    printerStatus: (id: number) => request<PrinterStatus>(`/hub/printers/${id}/status`),
    retriggerPrinter: (id: number, full = false) =>
      request<PrinterStatus>(`/hub/printers/${id}/retrigger?full=${full ? 'true' : 'false'}`, { method: 'POST' }),
    bambuLogin: (data: { email: string; password: string; region?: string; code?: string; tfa_key?: string }) =>
      request<BambuLoginResult>('/hub/printers/bambu-login', { method: 'POST', body: JSON.stringify(data) }),
    // Filament inventory
    filaments: (includeArchived = false) =>
      request<FilamentSpool[]>(`/hub/filaments${includeArchived ? '?include_archived=true' : ''}`),
    saveFilament: (data: Partial<FilamentSpool>) =>
      data.id
        ? request<FilamentSpool>(`/hub/filaments/${data.id}`, { method: 'PUT', body: JSON.stringify(data) })
        : request<FilamentSpool>('/hub/filaments', { method: 'POST', body: JSON.stringify(data) }),
    saveFilamentBatch: (spool: Partial<FilamentSpool>, quantity: number) =>
      request<FilamentSpool[]>('/hub/filaments/batch', {
        method: 'POST',
        body: JSON.stringify({ spool, quantity }),
      }),
    deleteFilament: (id: number) => request<void>(`/hub/filaments/${id}`, { method: 'DELETE' }),
    syncFilamentsAms: () => request<{ created: number; updated: number; slots_detected: number }>('/hub/filaments/sync-ams', { method: 'POST' }),
    // Print planner & calendar
    plan: () => request<PrintPlanItem[]>('/hub/plan'),
    savePlanItem: (data: Partial<PrintPlanItem>) =>
      data.id
        ? request<PrintPlanItem>(`/hub/plan/${data.id}`, { method: 'PUT', body: JSON.stringify(data) })
        : request<PrintPlanItem>('/hub/plan', { method: 'POST', body: JSON.stringify(data) }),
    deletePlanItem: (id: number) => request<void>(`/hub/plan/${id}`, { method: 'DELETE' }),
    reorderPlan: (entries: { id: number; scheduled_date: string | null; order_index: number }[]) =>
      request<{ ok: boolean; updated: number }>('/hub/plan/reorder', { method: 'POST', body: JSON.stringify(entries) }),
    fetchPlanUrl: (url: string) =>
      request<FetchedLinkMeta>('/hub/plan/fetch-url', { method: 'POST', body: JSON.stringify({ url }) }),
    parsePlanContent: (url: string, content: string) =>
      request<FetchedLinkMeta>('/hub/plan/parse-content', { method: 'POST', body: JSON.stringify({ url, content }) }),
    batchFetchPlanUrls: (text: string) =>
      request<{ items: FetchedLinkMeta[] }>('/hub/plan/batch-fetch', { method: 'POST', body: JSON.stringify({ text }) }),
    batchCreatePlan: (items: Partial<PrintPlanItem>[]) =>
      request<PrintPlanItem[]>('/hub/plan/batch-create', { method: 'POST', body: JSON.stringify(items) }),
  },

  // Web Push notifications
  push: {
    vapidKey: () => request<{ public_key: string }>('/push/vapid-key'),
    subscriptions: () =>
      request<
        {
          id: number;
          endpoint: string;
          notify_print_events: boolean;
          notify_every_layer: boolean;
          notify_tasks: boolean;
        }[]
      >('/push/subscriptions'),
    subscribe: (data: {
      endpoint: string;
      keys: { p256dh: string; auth: string };
      notify_print_events: boolean;
      notify_every_layer: boolean;
      notify_tasks: boolean;
    }) => request('/push/subscribe', { method: 'POST', body: JSON.stringify(data) }),
    updatePrefs: (data: {
      endpoint?: string;
      notify_print_events?: boolean;
      notify_every_layer?: boolean;
      notify_tasks?: boolean;
    }) => request<{ updated: number }>('/push/preferences', { method: 'PATCH', body: JSON.stringify(data) }),
    unsubscribe: (endpoint: string) =>
      request<{ ok: boolean }>('/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint }) }),
    test: () => request<{ ok: boolean; sent: number; failed: number }>('/push/test', { method: 'POST' }),
    testLayer: () =>
      request<{ ok: boolean; layer: number; sent: number; failed: number }>('/push/test-layer', { method: 'POST' }),
  },

  // File library
  library: {
    files: (q = '') => request<LibraryFile[]>(`/library/files${q}`),
    folders: () => request<string[]>('/library/folders'),
    file: (id: number) => request<LibraryFile>(`/library/files/${id}`),
    create: (form: FormData) => request<LibraryFile>('/library/files', { method: 'POST', body: form }),
    update: (id: number, data: Partial<LibraryFile>) =>
      request<LibraryFile>(`/library/files/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    addVersion: (id: number, form: FormData) => request<LibraryFile>(`/library/files/${id}/versions`, { method: 'POST', body: form }),
    restore: (id: number, versionId: number) =>
      request<LibraryFile>(`/library/files/${id}/versions/${versionId}/restore`, { method: 'POST' }),
    deleteVersion: (id: number, versionId: number) =>
      request<void>(`/library/files/${id}/versions/${versionId}`, { method: 'DELETE' }),
    remove: (id: number) => request<void>(`/library/files/${id}`, { method: 'DELETE' }),
    putThumb: (versionId: number, png: Blob) => {
      const f = new FormData();
      f.append('thumbnail', png, 'thumb.png');
      return request(`/library/versions/${versionId}/thumbnail`, { method: 'PUT', body: f });
    },
    link: (id: number, target_type: LinkTarget, target_id: number) =>
      request(`/library/files/${id}/links`, { method: 'POST', body: JSON.stringify({ target_type, target_id }) }),
    unlink: (id: number, target_type: LinkTarget, target_id: number) =>
      request<void>(`/library/files/${id}/links/${target_type}/${target_id}`, { method: 'DELETE' }),
    linked: (target_type: LinkTarget, target_id: number) =>
      request<LibraryFile[]>(`/library/linked?target_type=${target_type}&target_id=${target_id}`),
    mediaToken: () => request<{ token: string; expires_in: number }>('/library/media-token'),
  },
};
