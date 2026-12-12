from pathlib import Path
from sqlmodel import SQLModel, create_engine, Session
from sqlalchemy import event, inspect
from sqlalchemy.engine import Engine
from app.core.config import settings

IS_SQLITE = settings.DATABASE_URL.startswith("sqlite")
connect_args = {"check_same_thread": False} if IS_SQLITE else {}

engine = create_engine(
    settings.DATABASE_URL,
    echo=False,
    connect_args=connect_args,
    pool_pre_ping=True,
)


@event.listens_for(Engine, "connect")
def set_sqlite_pragma(dbapi_connection, connection_record):
    if dbapi_connection.__class__.__module__.startswith("sqlite3"):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "migrations"


def alembic_config(url: str | None = None):
    from alembic.config import Config

    cfg = Config()
    cfg.set_main_option("script_location", str(MIGRATIONS_DIR))
    cfg.set_main_option("sqlalchemy.url", (url or settings.DATABASE_URL).replace("%", "%%"))
    return cfg


def run_migrations(url: str | None = None) -> None:
    """Bring the database schema up to date.

    Databases created by the original app (tables but no alembic_version)
    are stamped at the legacy baseline first, then upgraded in place.
    """
    from alembic import command

    target_engine = engine if url is None else create_engine(url)
    tables = set(inspect(target_engine).get_table_names())
    cfg = alembic_config(url)
    if "alembic_version" not in tables and "task" in tables:
        command.stamp(cfg, "0001_legacy")
    command.upgrade(cfg, "head")
    if url is not None:
        target_engine.dispose()


def create_db_and_tables():
    """Used by tests: build the schema straight from the models."""
    SQLModel.metadata.create_all(engine)


def get_session():
    with Session(engine) as session:
        yield session
