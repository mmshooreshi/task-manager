import random
from typing import List, Optional
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import Session, select
from app.database import get_session
from app.models import User, UserCreate, UserLogin, UserRead, Token, Project
from app.core.security import hash_password, verify_password, create_access_token
from app.api.deps import get_current_user

router = APIRouter(prefix="/auth", tags=["auth"])

AVATAR_COLORS = ['#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#3b82f6', '#f97316', '#14b8a6']
AVATAR_EMOJIS = ['🦊', '🐼', '🦁', '🐨', '🐯', '🦄', '🐙', '🐸', '🦉', '🚀', '⚡', '💎']

class ProfileUpdate(BaseModel):
    avatar_color: Optional[str] = None
    avatar_emoji: Optional[str] = None

@router.post("/register", response_model=Token, status_code=status.HTTP_201_CREATED)
def register(user_in: UserCreate, session: Session = Depends(get_session)):
    existing_email = session.exec(select(User).where(User.email == user_in.email.lower())).first()
    if existing_email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An account with this email already exists."
        )
    
    existing_username = session.exec(select(User).where(User.username == user_in.username.strip())).first()
    if existing_username:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This username is already taken."
        )
    
    avatar_color = user_in.avatar_color or random.choice(AVATAR_COLORS)
    avatar_emoji = user_in.avatar_emoji or random.choice(AVATAR_EMOJIS)

    user = User(
        email=user_in.email.lower().strip(),
        username=user_in.username.strip(),
        hashed_password=hash_password(user_in.password),
        avatar_color=avatar_color,
        avatar_emoji=avatar_emoji
    )
    session.add(user)
    session.commit()
    session.refresh(user)

    # Automatically create default "Inbox" and "Core" projects
    default_inbox = Project(
        user_id=user.id,
        name="Inbox",
        color="#06b6d4",
        icon="inbox",
        description="Landing for incoming tasks"
    )
    default_work = Project(
        user_id=user.id,
        name="Engineering",
        color="#8b5cf6",
        icon="code",
        description="Core product and features"
    )
    session.add(default_inbox)
    session.add(default_work)
    session.commit()

    token = create_access_token(user.id)
    return Token(
        access_token=token,
        token_type="bearer",
        user=UserRead(
            id=user.id,
            email=user.email,
            username=user.username,
            avatar_color=user.avatar_color,
            avatar_emoji=user.avatar_emoji,
            created_at=user.created_at
        )
    )

@router.post("/login", response_model=Token)
def login(login_in: UserLogin, session: Session = Depends(get_session)):
    identifier = login_in.username_or_email.strip().lower()
    user = session.exec(
        select(User).where((User.email == identifier) | (User.username == identifier))
    ).first()

    if not user or not verify_password(login_in.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email/username or password."
        )

    token = create_access_token(user.id)
    return Token(
        access_token=token,
        token_type="bearer",
        user=UserRead(
            id=user.id,
            email=user.email,
            username=user.username,
            avatar_color=user.avatar_color or "#06b6d4",
            avatar_emoji=user.avatar_emoji or "🦊",
            created_at=user.created_at
        )
    )

@router.get("/me", response_model=UserRead)
def read_current_user(current_user: User = Depends(get_current_user)):
    return UserRead(
        id=current_user.id,
        email=current_user.email,
        username=current_user.username,
        avatar_color=current_user.avatar_color or "#06b6d4",
        avatar_emoji=current_user.avatar_emoji or "🦊",
        created_at=current_user.created_at
    )

@router.put("/profile", response_model=UserRead)
def update_profile(
    profile_in: ProfileUpdate,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    if profile_in.avatar_color:
        current_user.avatar_color = profile_in.avatar_color
    if profile_in.avatar_emoji:
        current_user.avatar_emoji = profile_in.avatar_emoji
    session.add(current_user)
    session.commit()
    session.refresh(current_user)
    return UserRead(
        id=current_user.id,
        email=current_user.email,
        username=current_user.username,
        avatar_color=current_user.avatar_color,
        avatar_emoji=current_user.avatar_emoji,
        created_at=current_user.created_at
    )

@router.get("/users", response_model=List[UserRead])
def list_team_users(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    users = session.exec(select(User)).all()
    return [
        UserRead(
            id=u.id,
            email=u.email,
            username=u.username,
            avatar_color=u.avatar_color or "#06b6d4",
            avatar_emoji=u.avatar_emoji or "🦊",
            created_at=u.created_at
        ) for u in users
    ]
