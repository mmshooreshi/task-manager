import { Task, Project, User } from '../types';

const API_BASE = '/api';

export function getStoredToken(): string | null {
  return localStorage.getItem('wandos_token');
}

export function setStoredToken(token: string) {
  localStorage.setItem('wandos_token', token);
}

export function removeStoredToken() {
  localStorage.removeItem('wandos_token');
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

  if (response.status === 401) {
    removeStoredToken();
    window.dispatchEvent(new CustomEvent('wandos-unauthorized'));
    throw new Error('Unauthorized');
  }

  if (!response.ok) {
    let errMessage = 'Request failed';
    try {
      const errData = await response.json();
      errMessage = errData.detail || errData.message || errMessage;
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

  async getMe() {
    return request<User>('/auth/me');
  },

  async updateProfile(data: { avatar_color?: string; avatar_emoji?: string }) {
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
};
