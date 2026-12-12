from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import List
import os

class Settings(BaseSettings):
    PROJECT_NAME: str = "WANDOS Tasks"
    SECRET_KEY: str = os.getenv("SECRET_KEY", "wandos-super-secret-key-change-in-production-min32chars")
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 30  # 30 days for mobile app convenience
    DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite:///./wandos.db")
    ALLOWED_ORIGINS: List[str] = ["*"]

    model_config = SettingsConfigDict(env_file=".env", extra="allow")

settings = Settings()

