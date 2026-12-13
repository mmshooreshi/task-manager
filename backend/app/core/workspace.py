"""Workspace-level helpers: app settings, audit log, user serialization, admin bootstrap."""
import json
import logging
from typing import Any, Dict, Optional
from sqlmodel import Session, select
from app.models import AppSetting, AuditLog, User, UserRead

log = logging.getLogger("wandos")

DEFAULT_SETTINGS: Dict[str, Any] = {
    "workspace_name": "WANDOS",
    "allow_registration": True,
    "default_role": "member",  # role given to self-registered users
    "demo_mode": False,
}


def is_demo_mode(session: Session) -> bool:
    row = session.get(AppSetting, "demo_mode")
    if not row or not row.value:
        return bool(DEFAULT_SETTINGS["demo_mode"])
    try:
        return bool(json.loads(row.value))
    except (ValueError, TypeError):
        return row.value.strip().lower() == "true"


def get_settings(session: Session) -> Dict[str, Any]:
    stored = {s.key: s.value for s in session.exec(select(AppSetting)).all()}
    out = dict(DEFAULT_SETTINGS)
    for k, v in stored.items():
        try:
            out[k] = json.loads(v)
        except (ValueError, TypeError):
            out[k] = v
    return out


def set_settings(session: Session, values: Dict[str, Any]) -> Dict[str, Any]:
    for k, v in values.items():
        if k not in DEFAULT_SETTINGS:
            continue
        row = session.get(AppSetting, k) or AppSetting(key=k)
        row.value = json.dumps(v)
        session.add(row)
    session.commit()
    return get_settings(session)


def audit(session: Session, actor: Optional[User], action: str,
          target_type: Optional[str] = None, target_id: Optional[int] = None,
          detail: Optional[str] = None, commit: bool = True) -> None:
    session.add(AuditLog(
        actor_id=actor.id if actor else None,
        action=action, target_type=target_type, target_id=target_id, detail=detail,
    ))
    if commit:
        session.commit()


def user_read(u: User) -> UserRead:
    return UserRead(
        id=u.id, email=u.email, username=u.username, display_name=u.display_name,
        role=u.role or "member", is_active=u.is_active if u.is_active is not None else True,
        avatar_color=u.avatar_color or "#06b6d4", avatar_emoji=u.avatar_emoji or "🦊",
        status_text=u.status_text, last_seen_at=u.last_seen_at, created_at=u.created_at,
    )


def admin_count(session: Session) -> int:
    return len(session.exec(select(User).where(User.role == "admin", User.is_active == True)).all())  # noqa: E712


def bootstrap_admin(session: Session) -> None:
    """Create the first admin from ADMIN_* env vars if there is no admin yet."""
    from app.core.config import settings
    from app.core.security import hash_password

    if admin_count(session) > 0:
        return
    if not (settings.ADMIN_EMAIL and settings.ADMIN_PASSWORD):
        return
    username = settings.ADMIN_USERNAME or settings.ADMIN_EMAIL.split("@")[0]
    existing = session.exec(
        select(User).where((User.email == settings.ADMIN_EMAIL.lower()) | (User.username == username))
    ).first()
    if existing:
        existing.role = "admin"
        existing.is_active = True
        session.add(existing)
        log.info("Promoted existing user %s to admin", existing.username)
    else:
        session.add(User(
            email=settings.ADMIN_EMAIL.lower(), username=username,
            hashed_password=hash_password(settings.ADMIN_PASSWORD),
            role="admin", avatar_emoji="👑", avatar_color="#f59e0b",
        ))
        log.info("Created bootstrap admin %s", username)
    session.commit()
