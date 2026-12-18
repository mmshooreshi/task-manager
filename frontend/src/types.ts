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
  demo_mode?: boolean;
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
  demo_mode?: boolean;
}

export interface DemoStatus {
  demo_mode: boolean;
  counts: Record<string, number>;
}

export interface BackupInfo {
  name: string;
  size: number;
  created_at: string;
}

export type ViewType = 'board' | 'list' | 'today' | 'upcoming' | 'mine';

export type AppTheme = 'youtrack' | 'midnight' | 'monokai' | 'nord' | 'emerald';
export type AppDensity = 'compact' | 'normal' | 'cozy';

// ---------------- Library ----------------
export interface FileVersionInfo {
  id: number;
  version: number;
  filename: string;
  size: number;
  sha256: string;
  mime?: string | null;
  note?: string | null;
  uploaded_by?: number | null;
  created_at: string;
  has_thumb: boolean;
}

export interface LibraryFile {
  id: number;
  name: string;
  description?: string | null;
  folder: string;
  tags: string;
  kind: string;
  link_url?: string | null;
  created_by?: number | null;
  created_at: string;
  updated_at: string;
  current: FileVersionInfo | null;
  version_count: number;
  versions?: FileVersionInfo[];
  links: { target_type: LinkTarget; target_id: number; label?: string }[];
}

export type LinkTarget = 'task' | 'procedure' | 'profile' | 'print_log';

// ---------------- Print hub ----------------
export type ProfileKind = 'filament' | 'process' | 'machine';

export interface PrintProfile {
  id: number;
  name: string;
  kind: ProfileKind;
  material?: string | null;
  brand?: string | null;
  color?: string | null;
  nozzle?: string | null;
  plate?: string | null;
  settings: Record<string, string | number>;
  notes?: string | null;
  tags: string;
  is_favorite: boolean;
  created_by?: number | null;
  updated_by?: number | null;
  updated_at: string;
  files: LibraryFile[];
}

export interface Procedure {
  id: number;
  title: string;
  category: string;
  summary?: string | null;
  body: string;
  tags: string;
  revision: number;
  created_by?: number | null;
  updated_by?: number | null;
  updated_at: string;
  files: LibraryFile[];
  revisions?: { revision: number; title: string; edited_by: number | null; created_at: string }[];
}

export type PrintOutcome = 'success' | 'partial' | 'failed' | 'in_progress';

export interface PrintLog {
  id: number;
  title: string;
  printed_on?: string | null;
  printer_id?: number | null;
  outcome: PrintOutcome;
  rating?: number | null;
  filament_profile_id?: number | null;
  process_profile_id?: number | null;
  material?: string | null;
  duration_min?: number | null;
  filament_g?: number | null;
  settings: Record<string, string | number>;
  issues?: string | null;
  lessons?: string | null;
  tags: string;
  task_id?: number | null;
  file_id?: number | null;
  plan_item_id?: number | null;
  source?: 'manual' | 'bambu_mqtt' | 'bambu_cloud';
  external_job_id?: string | null;
  cover_url?: string | null;
  started_at?: string | null;
  ended_at?: string | null;
  raw_cloud?: Record<string, any>;
  has_raw_cloud?: boolean;
  created_by?: number | null;
  created_at: string;
  files: LibraryFile[];
}

export interface Printer {
  id: number;
  name: string;
  model: string;
  connection_mode: 'lan' | 'cloud';
  host?: string | null;
  serial?: string | null;
  has_access_code: boolean;
  cloud_region: 'global' | 'cn';
  cloud_user_id?: string | null;
  has_cloud_token: boolean;
  backfill_complete?: boolean;
  connect_enabled: boolean;
  notes?: string | null;
}

export interface BambuCloudDevice {
  serial: string;
  name: string;
  model: string;
}

export interface BambuLoginResult {
  status: 'ok' | 'verify_code' | 'tfa';
  token?: string;
  user_id?: string;
  tfa_key?: string;
  devices?: BambuCloudDevice[];
  message?: string;
}

export interface PrinterStatus {
  enabled: boolean;
  connected: boolean;
  error: string | null;
  last_update: number | null;
  sync_health?: {
    mode: string;
    backfill_complete: boolean;
    active_log_count: number;
    latest_log_title?: string | null;
    latest_log_outcome?: string | null;
    latest_log_updated_at?: string | null;
    out_of_sync_reason?: string | null;
  };
  retrigger?: {
    mqtt_restarted: boolean;
    deduped: number;
    cloud?: { created?: number; updated?: number; skipped?: number; error?: string } | null;
  };
  status: null | {
    gcode_state?: string;
    mc_percent?: number;
    mc_remaining_time?: number;
    layer_num?: number;
    total_layer_num?: number;
    nozzle_temper?: number;
    nozzle_target_temper?: number;
    bed_temper?: number;
    bed_target_temper?: number;
    chamber_temper?: number;
    subtask_name?: string;
    print_error?: number;
    hms_count?: number;
    ams: { unit: string; slot: string; type: string; name: string; color: string | null; remain: number | null }[];
  };
}

export interface HubSummary {
  profiles: number;
  procedures: number;
  logs: number;
  success_rate: number | null;
  filament_g: number;
  print_hours: number;
}

export type PlanStatus = 'planned' | 'printing' | 'printed' | 'postponed' | 'skipped';

export interface PrintPlanItem {
  id: number;
  title: string;
  group_name: string;
  source_url?: string | null;
  image_url?: string | null;
  image_candidates: string[];
  scheduled_date?: string | null;
  scheduled_time?: string | null;
  order_index: number;
  status: PlanStatus;
  postponed_to?: string | null;
  est_duration_min?: number | null;
  est_filament_g?: number | null;
  material?: string | null;
  color_hex?: string | null;
  spool_id?: number | null;
  printer_id?: number | null;
  notes?: string | null;
  created_by?: number | null;
  created_at: string;
  updated_at: string;
}

export interface FetchedLinkMeta {
  source_url: string;
  title: string;
  description: string;
  image_url: string | null;
  images: string[];
  est_duration_min: number | null;
  est_filament_g: number | null;
  material: string | null;
  blocked?: boolean;
  strategy?: string;
  warning: string | null;
}

export interface FilamentSpool {
  id: number;
  name: string;
  brand: string;
  material: string;
  color_name: string;
  color_hex: string;
  initial_g: number;
  remaining_g: number;
  price?: number | null;
  currency: string;
  purchased_on?: string | null;
  vendor_name?: string | null;
  vendor_phone?: string | null;
  vendor_url?: string | null;
  filament_code?: string | null;
  printer_id?: number | null;
  ams_unit?: number | null;
  ams_slot?: number | null;
  notes?: string | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}
