from datetime import datetime, timezone
from typing import Optional, List, Dict, Any
from sqlmodel import SQLModel, Field
from pydantic import EmailStr

# ----------------------------------------------------
# DATABASE MODELS
# ----------------------------------------------------

class User(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    email: str = Field(unique=True, index=True)
    username: str = Field(unique=True, index=True)
    hashed_password: str
    avatar_color: str = Field(default="#06b6d4")
    avatar_emoji: str = Field(default="🦊")
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class Project(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(index=True)
    name: str = Field(index=True)
    color: str = Field(default="#06b6d4")
    icon: str = Field(default="folder")
    description: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class Task(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(index=True)
    project_id: Optional[int] = Field(default=None, index=True)
    title: str = Field(index=True)
    description: Optional[str] = None
    priority: str = Field(default="medium")  # low, medium, high, urgent
    status: str = Field(default="todo")      # backlog, todo, in_progress, review, done
    is_completed: bool = Field(default=False, index=True)
    due_date: Optional[str] = None           # ISO string YYYY-MM-DD
    due_time: Optional[str] = None           # HH:MM
    reminder_at: Optional[str] = None        # ISO string for reminder
    tags: Optional[str] = Field(default="")  # Comma-separated tags
    subtasks_json: Optional[str] = Field(default="[]") # JSON list of {id, title, is_completed}
    comments_json: Optional[str] = Field(default="[]") # JSON list of {id, user_id, username, avatar_emoji, avatar_color, text, created_at}
    assignee_id: Optional[int] = Field(default=None, index=True)
    assignee_name: Optional[str] = Field(default=None)
    order_index: int = Field(default=0)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    completed_at: Optional[datetime] = None

# ----------------------------------------------------
# SCHEMAS / DTOs
# ----------------------------------------------------

class UserCreate(SQLModel):
    email: EmailStr
    username: str
    password: str
    avatar_color: Optional[str] = "#06b6d4"
    avatar_emoji: Optional[str] = "🦊"

class UserLogin(SQLModel):
    username_or_email: str
    password: str

class UserRead(SQLModel):
    id: int
    email: str
    username: str
    avatar_color: str = "#06b6d4"
    avatar_emoji: str = "🦊"
    created_at: datetime

class Token(SQLModel):
    access_token: str
    token_type: str = "bearer"
    user: UserRead

class ProjectCreate(SQLModel):
    name: str
    color: Optional[str] = "#06b6d4"
    icon: Optional[str] = "folder"
    description: Optional[str] = None

class ProjectUpdate(SQLModel):
    name: Optional[str] = None
    color: Optional[str] = None
    icon: Optional[str] = None
    description: Optional[str] = None

class ProjectRead(SQLModel):
    id: int
    name: str
    color: str
    icon: str
    description: Optional[str] = None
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
