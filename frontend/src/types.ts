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
  task_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface User {
  id: number;
  email: string;
  username: string;
  avatar_color: string;
  avatar_emoji: string;
  created_at: string;
}

export type ViewType = 'board' | 'list' | 'today' | 'upcoming';

export type AppTheme = 'youtrack' | 'midnight' | 'monokai' | 'nord' | 'emerald';
export type AppDensity = 'compact' | 'normal' | 'cozy';
