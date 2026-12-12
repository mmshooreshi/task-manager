export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'backlog' | 'todo' | 'in_progress' | 'review' | 'done';

export interface Subtask {
  id: string;
  title: string;
  is_completed: boolean;
}

export interface Comment {
  id: number;
  user_id: number;
  username: string;
  avatar_color: string;
  avatar_emoji: string;
  text: string;
  created_at: string;
}

export interface Task {
  id: number;
  user_id?: number;
  project_id?: number | null;
  title: string;
  description?: string | null;
  priority: Priority;
  status: TaskStatus;
  is_completed: boolean;
  due_date?: string | null;
  due_time?: string | null;
  reminder_at?: string | null;
  tags?: string;
  subtasks_json?: string;
  comments_json?: string;
  assignee_id?: number | null;
  assignee_name?: string | null;
  assignee_ids?: number[];
  can_edit?: boolean;
  order_index?: number;
  created_at?: string;
  updated_at?: string;
  completed_at?: string | null;
  _is_local_only?: boolean;
}

export interface Project {
  id: number;
  name: string;
  color: string;
  icon: string;
  description?: string | null;
  visibility?: 'team' | 'private';
  is_archived?: boolean;
  owner_id?: number;
  my_role?: ProjectRole | null;
  members?: { user_id: number; role: ProjectRole }[];
  task_count?: number;
  created_at?: string;
  updated_at?: string;
}

export type WorkspaceRole = 'admin' | 'member' | 'viewer';
export type ProjectRole = 'owner' | 'editor' | 'viewer';

export interface User {
  id: number;
  email: string;
  username: string;
  display_name?: string | null;
  role: WorkspaceRole;
  is_active: boolean;
  avatar_color: string;
  avatar_emoji: string;
  status_text?: string | null;
  last_seen_at?: string | null;
  created_at: string;
}

export interface PublicConfig {
  workspace_name: string;
  allow_registration: boolean;
  needs_setup: boolean;
}

export interface AdminStats {
  users: number;
  active_users: number;
  admins: number;
  seen_this_week: number;
  projects: number;
  tasks: number;
  open_tasks: number;
  completed_this_week: number;
  tasks_by_status: Record<string, number>;
}

export interface AuditEntry {
  id: number;
  actor_id: number | null;
  actor_name: string | null;
  action: string;
  target_type: string | null;
  target_id: number | null;
  detail: string | null;
  created_at: string;
}

export interface WorkspaceSettings {
  workspace_name: string;
  allow_registration: boolean;
  default_role: 'member' | 'viewer';
}

export interface BackupInfo {
  name: string;
  size: number;
  created_at: string;
}

export type ViewType = 'board' | 'list' | 'today' | 'upcoming' | 'mine';

export type AppTheme = 'youtrack' | 'midnight' | 'monokai' | 'nord' | 'emerald';
export type AppDensity = 'compact' | 'normal' | 'cozy';
