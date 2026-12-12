"""Backups: one zip with the database and every uploaded file."""
import shutil
import sqlite3
import subprocess
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List
from sqlalchemy.engine import make_url
from app.core.config import settings

KEEP = 14


def _dump_database(dest_dir: Path) -> Path:
    url = make_url(settings.DATABASE_URL)
    if url.get_backend_name() == "sqlite":
        out = dest_dir / "wandos.db"
        src = sqlite3.connect(url.database)
        dst = sqlite3.connect(out)
        with dst:
            src.backup(dst)  # consistent snapshot even while the app is running
        src.close()
        dst.close()
        return out
    out = dest_dir / "database.sql"
    env = {"PGPASSWORD": url.password or ""}
    import os
    env = {**os.environ, **env}
    cmd = ["pg_dump", "--no-owner", "-h", url.host or "localhost", "-p", str(url.port or 5432),
           "-U", url.username or "postgres", "-f", str(out), url.database]
    subprocess.run(cmd, check=True, env=env)
    return out


def create_backup() -> Dict:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    name = f"wandos-backup-{stamp}.zip"
    target = settings.backup_path / name
    with tempfile.TemporaryDirectory() as tmp:
        db_file = _dump_database(Path(tmp))
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
            z.write(db_file, db_file.name)
            uploads = settings.upload_path
            for f in uploads.rglob("*"):
                if f.is_file():
                    z.write(f, Path("uploads") / f.relative_to(uploads))
    for old in sorted(settings.backup_path.glob("wandos-backup-*.zip"))[:-KEEP]:
        old.unlink(missing_ok=True)
    return _info(target)


def _info(p: Path) -> Dict:
    st = p.stat()
    return {"name": p.name, "size": st.st_size,
            "created_at": datetime.fromtimestamp(st.st_mtime, timezone.utc).isoformat()}


def list_backups() -> List[Dict]:
    return [_info(p) for p in sorted(settings.backup_path.glob("wandos-backup-*.zip"), reverse=True)]


def restore_backup(zip_path: Path) -> None:
    """Restore a SQLite backup zip (stop the app first)."""
    url = make_url(settings.DATABASE_URL)
    if url.get_backend_name() != "sqlite":
        raise SystemExit("Restore of Postgres backups: unzip and run psql -f database.sql")
    with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(zip_path) as z:
        z.extractall(tmp)
        shutil.copy2(Path(tmp) / "wandos.db", url.database)
        src_uploads = Path(tmp) / "uploads"
        if src_uploads.exists():
            shutil.copytree(src_uploads, settings.upload_path, dirs_exist_ok=True)
