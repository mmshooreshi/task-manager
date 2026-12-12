import os
import secrets
from pathlib import Path
from typing import List, Optional
from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_SECRET_PLACEHOLDER = "change-me"


class Settings(BaseSettings):
    PROJECT_NAME: str = "WANDOS Tasks"
    # All persistent state (SQLite DB, uploads, generated secret, backups) lives here.
    DATA_DIR: str = "./data"
    SECRET_KEY: Optional[str] = None
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 30  # 30 days for mobile app convenience
    DATABASE_URL: Optional[str] = None
    ALLOWED_ORIGINS: List[str] = ["*"]
    # Optional first-admin bootstrap (only used when no admin exists yet)
    ADMIN_EMAIL: Optional[str] = None
    ADMIN_USERNAME: Optional[str] = None
    ADMIN_PASSWORD: Optional[str] = None
    # Max upload size in MB (library / print attachments)
    MAX_UPLOAD_MB: int = 200

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @property
    def data_path(self) -> Path:
        p = Path(self.DATA_DIR).resolve()
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def upload_path(self) -> Path:
        p = self.data_path / "uploads"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def backup_path(self) -> Path:
        p = self.data_path / "backups"
        p.mkdir(parents=True, exist_ok=True)
        return p


settings = Settings()

if not settings.DATABASE_URL:
    settings.DATABASE_URL = f"sqlite:///{(settings.data_path / 'wandos.db').as_posix()}"
else:
    # Hosted Postgres (Neon, Render, Supabase) hands out postgres:// URLs; we use psycopg 3
    for prefix in ("postgres://", "postgresql://"):
        if settings.DATABASE_URL.startswith(prefix):
            settings.DATABASE_URL = "postgresql+psycopg://" + settings.DATABASE_URL[len(prefix):]
            break

# No secret configured? Generate one once and keep it in the data dir so
# tokens survive restarts without anyone having to invent a key.
if not settings.SECRET_KEY or settings.SECRET_KEY.strip() in ("", DEFAULT_SECRET_PLACEHOLDER):
    secret_file = settings.data_path / "secret_key"
    if secret_file.exists():
        settings.SECRET_KEY = secret_file.read_text().strip()
    else:
        settings.SECRET_KEY = secrets.token_urlsafe(48)
        secret_file.write_text(settings.SECRET_KEY)
        try:
            os.chmod(secret_file, 0o600)
        except OSError:
            pass
