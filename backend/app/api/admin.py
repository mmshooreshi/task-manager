import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, EmailStr
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse
from sqlmodel import Session, select, func
from app.database import get_session
from app.models import (
    AuditLog, Project, ProjectMember, Task, TaskAssignee, User, UserRead, WORKSPACE_ROLES,
)
from app.api.deps import require_admin
from app.core.security import hash_password
from app.core.workspace import admin_count, audit, get_settings, is_demo_mode, set_settings, user_read
from app.core.demo_data import clear_demo_data, demo_counts, move_existing_to_demo, seed_demo_data
from app.core.backup import create_backup, list_backups

router = APIRouter(prefix="/admin", tags=["admin"])


class AdminUserCreate(BaseModel):
    email: EmailStr
    username: str
    display_name: Optional[str] = None
    role: str = "member"
    password: Optional[str] = None  # generated when empty
    avatar_emoji: Optional[str] = None


class AdminUserUpdate(BaseModel):
    display_name: Optional[str] = None
    role: Optional[str] = None
    is_active: Optional[bool] = None
    avatar_emoji: Optional[str] = None
    avatar_color: Optional[str] = None
    email: Optional[EmailStr] = None


class UserWithPassword(BaseModel):
    user: UserRead
    temporary_password: Optional[str] = None


class AuditRead(BaseModel):
    id: int
    actor_id: Optional[int]
    actor_name: Optional[str]
    action: str
    target_type: Optional[str]
    target_id: Optional[int]
    detail: Optional[str]
    created_at: datetime


def _temp_password() -> str:
    return secrets.token_urlsafe(9)


def _guard_last_admin(session: Session, target: User, new_role: Optional[str], new_active: Optional[bool]) -> None:
    losing = (new_role is not None and new_role != "admin") or new_active is False
    if target.role == "admin" and target.is_active and losing and admin_count(session) <= 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You can't remove the last active admin.")


@router.get("/stats")
def stats(session: Session = Depends(get_session), admin: User = Depends(require_admin)) -> Dict[str, Any]:
    users = session.exec(select(User)).all()
    week_ago = datetime.now(timezone.utc) - timedelta(days=7)

    def aware(d):
        return d.replace(tzinfo=timezone.utc) if d and d.tzinfo is None else d

    demo = is_demo_mode(session)
    tasks = session.exec(select(Task).where(Task.is_demo == demo)).all()  # noqa: E712
    by_status: Dict[str, int] = {}
    for t in tasks:
        by_status[t.status] = by_status.get(t.status, 0) + 1
    return {
        "users": len(users),
        "active_users": sum(1 for u in users if u.is_active),
        "admins": sum(1 for u in users if u.role == "admin" and u.is_active),
        "seen_this_week": sum(1 for u in users if u.last_seen_at and aware(u.last_seen_at) >= week_ago),
        "projects": session.exec(select(func.count(Project.id)).where(Project.is_demo == demo)).one(),  # noqa: E712
        "tasks": len(tasks),
        "open_tasks": sum(1 for t in tasks if not t.is_completed),
        "completed_this_week": sum(1 for t in tasks if t.completed_at and aware(t.completed_at) >= week_ago),
        "tasks_by_status": by_status,
    }


@router.get("/users", response_model=List[UserRead])
def list_users(session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    return [user_read(u) for u in session.exec(select(User).order_by(User.id)).all()]


@router.post("/users", response_model=UserWithPassword, status_code=status.HTTP_201_CREATED)
def create_user(body: AdminUserCreate, session: Session = Depends(get_session),
                admin: User = Depends(require_admin)):
    if body.role not in WORKSPACE_ROLES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Role must be admin, member or viewer.")
    email, username = body.email.lower().strip(), body.username.strip()
    if session.exec(select(User).where((User.email == email) | (User.username == username))).first():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That email or username is already in use.")
    password = body.password or _temp_password()
    if len(password) < 8:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Password must be at least 8 characters.")
    from app.api.auth import AVATAR_COLORS, AVATAR_EMOJIS
    import random
    user = User(
        email=email, username=username, display_name=(body.display_name or "").strip() or None,
        role=body.role, hashed_password=hash_password(password),
        avatar_emoji=body.avatar_emoji or random.choice(AVATAR_EMOJIS),
        avatar_color=random.choice(AVATAR_COLORS),
    )
    session.add(user)
    session.commit()
    session.refresh(user)
    audit(session, admin, "admin.user_create", "user", user.id, f"{username} ({body.role})")
    return UserWithPassword(user=user_read(user), temporary_password=None if body.password else password)


@router.patch("/users/{user_id}", response_model=UserRead)
def update_user(user_id: int, body: AdminUserUpdate, session: Session = Depends(get_session),
                admin: User = Depends(require_admin)):
    user = session.get(User, user_id)
    if not user:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    if body.role is not None and body.role not in WORKSPACE_ROLES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Role must be admin, member or viewer.")
    _guard_last_admin(session, user, body.role, body.is_active)
    changes = []
    for field in ("display_name", "role", "is_active", "avatar_emoji", "avatar_color"):
        value = getattr(body, field)
        if value is not None and getattr(user, field) != value:
            setattr(user, field, value)
            changes.append(f"{field}={value}")
    if body.email is not None and body.email.lower() != user.email:
        if session.exec(select(User).where(User.email == body.email.lower())).first():
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "That email is already in use.")
        user.email = body.email.lower()
        changes.append("email")
    session.add(user)
    session.commit()
    session.refresh(user)
    if changes:
        audit(session, admin, "admin.user_update", "user", user.id, ", ".join(changes))
    return user_read(user)


@router.post("/users/{user_id}/reset-password", response_model=UserWithPassword)
def reset_password(user_id: int, session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    user = session.get(User, user_id)
    if not user:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    password = _temp_password()
    user.hashed_password = hash_password(password)  # also invalidates their existing sessions
    session.add(user)
    session.commit()
    session.refresh(user)
    audit(session, admin, "admin.password_reset", "user", user.id, user.username)
    return UserWithPassword(user=user_read(user), temporary_password=password)


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(user_id: int, session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    """Permanently remove a user. Their tasks and projects are handed to the admin doing it."""
    user = session.get(User, user_id)
    if not user:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    if user.id == admin.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You can't delete your own account.")
    _guard_last_admin(session, user, None, False)
    for t in session.exec(select(Task).where(Task.user_id == user.id)).all():
        t.user_id = admin.id
        session.add(t)
    for p in session.exec(select(Project).where(Project.user_id == user.id)).all():
        p.user_id = admin.id
        session.add(p)
    for model in (TaskAssignee, ProjectMember):
        for row in session.exec(select(model).where(model.user_id == user.id)).all():
            session.delete(row)
    for t in session.exec(select(Task).where(Task.assignee_id == user.id)).all():
        t.assignee_id, t.assignee_name = None, None
        session.add(t)
    name = user.username
    session.delete(user)
    audit(session, admin, "admin.user_delete", "user", user_id, name, commit=False)
    session.commit()
    return None


@router.get("/settings")
def read_settings(session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    return get_settings(session)


@router.put("/settings")
def write_settings(values: Dict[str, Any], session: Session = Depends(get_session),
                   admin: User = Depends(require_admin)):
    if "default_role" in values and values["default_role"] not in ("member", "viewer"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Default role must be member or viewer.")
    result = set_settings(session, values)
    audit(session, admin, "admin.settings", detail=", ".join(f"{k}={v}" for k, v in values.items()))
    return result


@router.get("/audit", response_model=List[AuditRead])
def read_audit(
    limit: int = Query(200, le=1000),
    actor_id: Optional[int] = None,
    prefix: Optional[str] = None,
    q: Optional[str] = None,
    session: Session = Depends(get_session),
    admin: User = Depends(require_admin),
):
    stmt = select(AuditLog)
    if actor_id is not None:
        stmt = stmt.where(AuditLog.actor_id == actor_id)
    if prefix:
        stmt = stmt.where(AuditLog.action.startswith(prefix))
    rows = session.exec(stmt.order_by(AuditLog.id.desc()).limit(limit)).all()
    names = {u.id: (u.display_name or u.username) for u in session.exec(select(User)).all()}
    out = [AuditRead(**r.model_dump(), actor_name=names.get(r.actor_id)) for r in rows]
    if q and q.strip():
        needle = q.strip().lower()
        out = [
            e for e in out
            if needle in f"{e.action} {e.detail or ''} {e.actor_name or ''} {e.target_type or ''}".lower()
        ]
    return out


@router.get("/projects")
def all_projects(session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    from app.api.projects import project_read
    demo = is_demo_mode(session)
    return [project_read(session, p, "owner") for p in session.exec(select(Project).where(Project.is_demo == demo).order_by(Project.id)).all()]  # noqa: E712


# ---------------- Demo Mode ----------------

class DemoToggleIn(BaseModel):
    enabled: bool
    seed_if_empty: bool = True


@router.get("/demo/status")
def demo_status(session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    return {"demo_mode": is_demo_mode(session), "counts": demo_counts(session)}


@router.post("/demo/toggle")
def demo_toggle(body: DemoToggleIn, session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    set_settings(session, {"demo_mode": bool(body.enabled)})
    if body.enabled and body.seed_if_empty:
        seed_demo_data(session, admin)
    audit(session, admin, "admin.demo_mode", detail=f"enabled={body.enabled}")
    return {"demo_mode": is_demo_mode(session), "counts": demo_counts(session)}


@router.post("/demo/seed")
def demo_seed(session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    counts = seed_demo_data(session, admin)
    audit(session, admin, "admin.demo_seed")
    return {"demo_mode": is_demo_mode(session), "counts": counts}


@router.post("/demo/move-existing")
def demo_move_existing(session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    moved = move_existing_to_demo(session)
    set_settings(session, {"demo_mode": False})
    audit(session, admin, "admin.demo_move_existing")
    return {"demo_mode": False, "moved": moved, "counts": demo_counts(session)}


@router.delete("/demo")
def demo_clear(session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    deleted = clear_demo_data(session)
    set_settings(session, {"demo_mode": False})
    audit(session, admin, "admin.demo_clear")
    return {"demo_mode": False, "deleted": deleted, "counts": demo_counts(session)}


@router.get("/backups")
def backups(admin: User = Depends(require_admin)):
    return list_backups()


@router.post("/backups")
def make_backup(session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    info = create_backup()
    audit(session, admin, "admin.backup", detail=info["name"])
    return info


@router.get("/backups/{name}")
def download_backup(name: str, admin: User = Depends(require_admin)):
    match = next((b for b in list_backups() if b["name"] == name), None)
    if not match:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Backup not found")
    from app.core.config import settings
    return FileResponse(settings.backup_path / name, filename=name, media_type="application/zip")
