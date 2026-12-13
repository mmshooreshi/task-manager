from datetime import datetime, timezone
from typing import Optional, List, Dict, Any
from sqlmodel import SQLModel, Field
from sqlalchemy import UniqueConstraint
from pydantic import EmailStr


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


# ----------------------------------------------------
# Roles
# ----------------------------------------------------
# Workspace roles: admin (everything), member (create & edit), viewer (read + comment)
WORKSPACE_ROLES = ("admin", "member", "viewer")
# Project roles: owner (manage project + members), editor (edit tasks), viewer (read + comment)
PROJECT_ROLES = ("owner", "editor", "viewer")
PROJECT_VISIBILITY = ("team", "private")

# ----------------------------------------------------
# DATABASE MODELS
# ----------------------------------------------------

class User(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    email: str = Field(unique=True, index=True)
    username: str = Field(unique=True, index=True)
    hashed_password: str
    display_name: Optional[str] = None
    role: str = Field(default="member", index=True)
    is_active: bool = Field(default=True)
    avatar_color: str = Field(default="#06b6d4")
    avatar_emoji: str = Field(default="🦊")
    status_text: Optional[str] = None  # short "what I'm up to" line
    last_seen_at: Optional[datetime] = None
    created_at: datetime = Field(default_factory=utcnow)


class Project(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(index=True)  # creator / original owner
    name: str = Field(index=True)
    color: str = Field(default="#06b6d4")
    icon: str = Field(default="folder")
    description: Optional[str] = None
    visibility: str = Field(default="team")  # team | private
    is_archived: bool = Field(default=False)
    is_demo: bool = Field(default=False, index=True)
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class ProjectMember(SQLModel, table=True):
    __tablename__ = "project_member"
    __table_args__ = (UniqueConstraint("project_id", "user_id", name="uq_project_member"),)
    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: int = Field(index=True)
    user_id: int = Field(index=True)
    role: str = Field(default="editor")
    created_at: datetime = Field(default_factory=utcnow)


class Task(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(index=True)  # creator
    project_id: Optional[int] = Field(default=None, index=True)
    title: str = Field(index=True)
    description: Optional[str] = None
    priority: str = Field(default="medium")  # low, medium, high, urgent
    status: str = Field(default="todo")      # backlog, todo, in_progress, review, done
    is_completed: bool = Field(default=False, index=True)
    due_date: Optional[str] = None
    due_time: Optional[str] = None
    reminder_at: Optional[str] = None
    tags: Optional[str] = Field(default="")
    subtasks_json: Optional[str] = Field(default="[]")
    comments_json: Optional[str] = Field(default="[]")
    assignee_id: Optional[int] = Field(default=None, index=True)  # primary assignee (kept for compat)
    assignee_name: Optional[str] = Field(default=None)
    order_index: int = Field(default=0)
    is_demo: bool = Field(default=False, index=True)
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)
    completed_at: Optional[datetime] = None


class TaskAssignee(SQLModel, table=True):
    __tablename__ = "task_assignee"
    __table_args__ = (UniqueConstraint("task_id", "user_id", name="uq_task_assignee"),)
    id: Optional[int] = Field(default=None, primary_key=True)
    task_id: int = Field(index=True)
    user_id: int = Field(index=True)
    created_at: datetime = Field(default_factory=utcnow)


class AppSetting(SQLModel, table=True):
    __tablename__ = "app_setting"
    key: str = Field(primary_key=True)
    value: str = ""


class AuditLog(SQLModel, table=True):
    __tablename__ = "audit_log"
    id: Optional[int] = Field(default=None, primary_key=True)
    actor_id: Optional[int] = Field(default=None, index=True)
    action: str = Field(index=True)
    target_type: Optional[str] = None
    target_id: Optional[int] = None
    detail: Optional[str] = None
    created_at: datetime = Field(default_factory=utcnow, index=True)


class PushSubscription(SQLModel, table=True):
    __tablename__ = "push_subscription"
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(index=True)
    endpoint: str = Field(unique=True, index=True)
    p256dh: str
    auth: str
    user_agent: Optional[str] = None
    notify_print_events: bool = Field(default=True)
    notify_every_layer: bool = Field(default=False)
    notify_tasks: bool = Field(default=True)
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


# ----------------------------------------------------
# SCHEMAS / DTOs
# ----------------------------------------------------

class UserCreate(SQLModel):
    email: EmailStr
    username: str
    password: str
    display_name: Optional[str] = None
    avatar_color: Optional[str] = None
    avatar_emoji: Optional[str] = None


class UserLogin(SQLModel):
    username_or_email: str
    password: str


class UserRead(SQLModel):
    id: int
    email: str
    username: str
    display_name: Optional[str] = None
    role: str = "member"
    is_active: bool = True
    avatar_color: str = "#06b6d4"
    avatar_emoji: str = "🦊"
    status_text: Optional[str] = None
    last_seen_at: Optional[datetime] = None
    created_at: datetime


class Token(SQLModel):
    access_token: str
    token_type: str = "bearer"
    user: UserRead


class ProjectMemberRead(SQLModel):
    user_id: int
    role: str


class ProjectCreate(SQLModel):
    name: str
    color: Optional[str] = "#06b6d4"
    icon: Optional[str] = "folder"
    description: Optional[str] = None
    visibility: Optional[str] = "team"


class ProjectUpdate(SQLModel):
    name: Optional[str] = None
    color: Optional[str] = None
    icon: Optional[str] = None
    description: Optional[str] = None
    visibility: Optional[str] = None
    is_archived: Optional[bool] = None


class ProjectRead(SQLModel):
    id: int
    name: str
    color: str
    icon: str
    description: Optional[str] = None
    visibility: str = "team"
    is_archived: bool = False
    owner_id: Optional[int] = None
    my_role: Optional[str] = None
    members: List[ProjectMemberRead] = []
    task_count: Optional[int] = 0
    created_at: datetime
    updated_at: datetime


class TaskCreate(SQLModel):
    title: str
    description: Optional[str] = None
    project_id: Optional[int] = None
    priority: Optional[str] = "medium"
    status: Optional[str] = "todo"
    due_date: Optional[str] = None
    due_time: Optional[str] = None
    reminder_at: Optional[str] = None
    tags: Optional[str] = ""
    subtasks_json: Optional[str] = "[]"
    comments_json: Optional[str] = "[]"
    assignee_id: Optional[int] = None
    assignee_name: Optional[str] = None
    assignee_ids: Optional[List[int]] = None
    order_index: Optional[int] = 0


class TaskUpdate(SQLModel):
    title: Optional[str] = None
    description: Optional[str] = None
    project_id: Optional[int] = None
    priority: Optional[str] = None
    status: Optional[str] = None
    is_completed: Optional[bool] = None
    due_date: Optional[str] = None
    due_time: Optional[str] = None
    reminder_at: Optional[str] = None
    tags: Optional[str] = None
    subtasks_json: Optional[str] = None
    comments_json: Optional[str] = None
    assignee_id: Optional[int] = None
    assignee_name: Optional[str] = None
    assignee_ids: Optional[List[int]] = None
    order_index: Optional[int] = None


class CommentCreate(SQLModel):
    text: str


class TaskRead(SQLModel):
    id: int
    user_id: int
    project_id: Optional[int] = None
    title: str
    description: Optional[str] = None
    priority: str
    status: str
    is_completed: bool
    due_date: Optional[str] = None
    due_time: Optional[str] = None
    reminder_at: Optional[str] = None
    tags: Optional[str] = ""
    subtasks_json: Optional[str] = "[]"
    comments_json: Optional[str] = "[]"
    assignee_id: Optional[int] = None
    assignee_name: Optional[str] = None
    assignee_ids: List[int] = []
    can_edit: bool = True
    order_index: int
    created_at: datetime
    updated_at: datetime
    completed_at: Optional[datetime] = None


class SyncBatchRequest(SQLModel):
    created_tasks: List[TaskCreate] = []
    updated_tasks: List[Dict[str, Any]] = []
    deleted_task_ids: List[int] = []


class SyncBatchResponse(SQLModel):
    tasks: List[TaskRead]
    projects: List[ProjectRead]
    synced_at: datetime


# Register print hub & library tables on the same metadata
from app import hub_models  # noqa: E402,F401
