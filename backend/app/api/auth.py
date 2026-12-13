import random
from typing import List, Optional
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import Session, select
from app.database import get_session
from app.models import User, UserCreate, UserLogin, UserRead, Token, Project, ProjectMember
from app.core.security import hash_password, verify_password, token_for
from app.core.workspace import get_settings, is_demo_mode, user_read, audit
from app.api.deps import get_current_user

router = APIRouter(prefix="/auth", tags=["auth"])

AVATAR_COLORS = ['#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#3b82f6', '#f97316', '#14b8a6']
AVATAR_EMOJIS = ['🦊', '🐼', '🦁', '🐨', '🐯', '🦄', '🐙', '🐸', '🦉', '🚀', '⚡', '💎', '🐲', '🤖', '👾', '🦖']


class ProfileUpdate(BaseModel):
    display_name: Optional[str] = None
    avatar_color: Optional[str] = None
    avatar_emoji: Optional[str] = None
    status_text: Optional[str] = None


class PasswordChange(BaseModel):
    current_password: str
    new_password: str


class PublicConfig(BaseModel):
    workspace_name: str
    allow_registration: bool
    needs_setup: bool
    demo_mode: bool = False


def validate_password(pw: str) -> None:
    if len(pw) < 8:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Password must be at least 8 characters.")


def clean_emoji(value: str) -> str:
    value = value.strip()
    if not value or len(value) > 16:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Pick a single emoji for your avatar.")
    return value


@router.get("/config", response_model=PublicConfig)
def public_config(session: Session = Depends(get_session)):
    """What the sign-in screen needs to know before anyone is logged in."""
    cfg = get_settings(session)
    has_users = session.exec(select(User.id)).first() is not None
    return PublicConfig(
        workspace_name=cfg["workspace_name"],
        allow_registration=bool(cfg["allow_registration"]) or not has_users,
        needs_setup=not has_users,
        demo_mode=bool(cfg.get("demo_mode", False)),
    )


@router.post("/register", response_model=Token, status_code=status.HTTP_201_CREATED)
def register(user_in: UserCreate, session: Session = Depends(get_session)):
    cfg = get_settings(session)
    is_first_user = session.exec(select(User.id)).first() is None
    if not is_first_user and not cfg["allow_registration"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN,
                            "Sign-up is turned off. Ask an admin to create an account for you.")
    validate_password(user_in.password)

    email = user_in.email.lower().strip()
    username = user_in.username.strip()
    if not username:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Username is required.")
    if session.exec(select(User).where(User.email == email)).first():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "An account with this email already exists.")
    if session.exec(select(User).where(User.username == username)).first():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This username is already taken.")

    user = User(
        email=email,
        username=username,
        display_name=(user_in.display_name or "").strip() or None,
        hashed_password=hash_password(user_in.password),
        role="admin" if is_first_user else (cfg.get("default_role") or "member"),
        avatar_color=user_in.avatar_color or random.choice(AVATAR_COLORS),
        avatar_emoji=clean_emoji(user_in.avatar_emoji) if user_in.avatar_emoji else random.choice(AVATAR_EMOJIS),
    )
    session.add(user)
    session.commit()
    session.refresh(user)

    if is_first_user:
        # Seed a shared starting point for the team in whichever mode is active
        demo = is_demo_mode(session)
        inbox = Project(user_id=user.id, name="Inbox", color="#06b6d4", icon="inbox",
                        description="Landing for incoming tasks", visibility="team", is_demo=demo)
        prints = Project(user_id=user.id, name="3D Printing", color="#f97316", icon="printer",
                         description="Print jobs, calibration and maintenance", visibility="team", is_demo=demo)
        session.add(inbox)
        session.add(prints)
        session.commit()

    audit(session, user, "user.register", "user", user.id,
          "first user, made admin" if is_first_user else None)
    return Token(access_token=token_for(user), user=user_read(user))


@router.post("/login", response_model=Token)
def login(login_in: UserLogin, session: Session = Depends(get_session)):
    identifier = login_in.username_or_email.strip()
    user = session.exec(
        select(User).where((User.email == identifier.lower()) | (User.username == identifier))
    ).first()
    if not user or not verify_password(login_in.password, user.hashed_password):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email/username or password.")
    if not user.is_active:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This account is disabled. Contact an admin.")
    audit(session, user, "user.login", "user", user.id, user.username)
    return Token(access_token=token_for(user), user=user_read(user))


@router.get("/me", response_model=UserRead)
def read_current_user(current_user: User = Depends(get_current_user)):
    return user_read(current_user)


@router.put("/profile", response_model=UserRead)
def update_profile(
    profile_in: ProfileUpdate,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    changed = []
    if profile_in.avatar_color and profile_in.avatar_color != current_user.avatar_color:
        current_user.avatar_color = profile_in.avatar_color
        changed.append("avatar_style")
    if profile_in.avatar_emoji and profile_in.avatar_emoji != current_user.avatar_emoji:
        old_e = current_user.avatar_emoji
        current_user.avatar_emoji = clean_emoji(profile_in.avatar_emoji)
        changed.append(f"glyph: {old_e} -> {current_user.avatar_emoji}")
    if profile_in.display_name is not None:
        nv = profile_in.display_name.strip()[:60] or None
        if nv != current_user.display_name:
            changed.append(f"name: {current_user.display_name or '-'} -> {nv or '-'}")
            current_user.display_name = nv
    if profile_in.status_text is not None:
        sv = profile_in.status_text.strip()[:120] or None
        if sv != current_user.status_text:
            changed.append(f"status: {sv or '(cleared)'}")
            current_user.status_text = sv
    session.add(current_user)
    if changed:
        audit(session, current_user, "user.profile_update", "user", current_user.id, ", ".join(changed), commit=False)
    session.commit()
    session.refresh(current_user)
    return user_read(current_user)


@router.post("/password", response_model=Token)
def change_password(
    body: PasswordChange,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    if not verify_password(body.current_password, current_user.hashed_password):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Current password is incorrect.")
    validate_password(body.new_password)
    current_user.hashed_password = hash_password(body.new_password)
    session.add(current_user)
    session.commit()
    session.refresh(current_user)
    audit(session, current_user, "user.password_change", "user", current_user.id)
    return Token(access_token=token_for(current_user), user=user_read(current_user))


@router.get("/users", response_model=List[UserRead])
def list_team_users(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Active teammates, for assignee pickers and avatars."""
    users = session.exec(select(User).where(User.is_active == True).order_by(User.username)).all()  # noqa: E712
    out = [user_read(u) for u in users]
    if current_user.role != "admin":
        for u in out:
            if u.id != current_user.id:
                u.email = ""
    return out
