"""File library: uploads with version history, thumbnails, and links to tasks / docs."""
import hashlib
import re
import shutil
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
import jwt
from pydantic import BaseModel
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlmodel import Session, select
from app.database import get_session
from app.models import Task, User
from app.hub_models import FileLink, FileVersion, LibraryFile, PrintLog, PrintProfile, Procedure
from app.api.deps import get_current_user
from app.core.config import settings
from app.core.permissions import task_role
from app.core.workspace import audit, is_demo_mode

router = APIRouter(prefix="/library", tags=["library"])

KINDS = {
    "stl": "stl", "3mf": "3mf", "obj": "obj", "step": "step", "stp": "step", "f3d": "cad", "scad": "cad",
    "gcode": "gcode", "bgcode": "gcode", "png": "image", "jpg": "image", "jpeg": "image", "webp": "image",
    "gif": "image", "pdf": "doc", "md": "doc", "txt": "doc", "json": "profile", "ini": "profile",
}
TARGET_TYPES = {"task", "procedure", "profile", "print_log"}
MEDIA_TTL_HOURS = 12


def now():
    return datetime.now(timezone.utc)


def kind_for(filename: str) -> str:
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    return KINDS.get(ext, "other")


def safe_name(filename: str) -> str:
    name = Path(filename).name
    name = re.sub(r"[^A-Za-z0-9._ -]+", "_", name).strip() or "file"
    return name[:120]


def files_dir() -> Path:
    p = settings.upload_path / "files"
    p.mkdir(parents=True, exist_ok=True)
    return p


def thumbs_dir() -> Path:
    p = settings.upload_path / "thumbs"
    p.mkdir(parents=True, exist_ok=True)
    return p


def require_writer(user: User) -> None:
    if user.role not in ("admin", "member"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Viewers can browse the library but not change it.")


# ---------------- Media tokens (for <img> / 3D viewer URLs) ----------------

def media_token(user: User) -> str:
    return jwt.encode({"sub": str(user.id), "scope": "media", "exp": now() + timedelta(hours=MEDIA_TTL_HOURS)},
                      settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def media_user(token: str = Query(...), session: Session = Depends(get_session)) -> User:
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    except jwt.PyJWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Link expired, reload the page")
    if payload.get("scope") != "media":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong token type")
    user = session.get(User, int(payload["sub"]))
    if not user or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Account disabled")
    return user


@router.get("/media-token")
def get_media_token(user: User = Depends(get_current_user)):
    return {"token": media_token(user), "expires_in": MEDIA_TTL_HOURS * 3600}


# ---------------- Serialization ----------------

def version_out(v: FileVersion) -> Dict[str, Any]:
    return {
        "id": v.id, "version": v.version, "filename": v.filename, "size": v.size, "sha256": v.sha256,
        "mime": v.mime, "note": v.note, "uploaded_by": v.uploaded_by, "created_at": v.created_at,
        "has_thumb": bool(v.thumb_name),
    }


def file_out(session: Session, f: LibraryFile, with_versions: bool = False) -> Dict[str, Any]:
    versions = session.exec(select(FileVersion).where(FileVersion.file_id == f.id)
                            .order_by(FileVersion.version.desc())).all()
    current = next((v for v in versions if v.id == f.current_version_id), versions[0] if versions else None)
    d = f.model_dump()
    d["current"] = version_out(current) if current else None
    d["version_count"] = len(versions)
    d["links"] = [{"target_type": l.target_type, "target_id": l.target_id}
                  for l in session.exec(select(FileLink).where(FileLink.file_id == f.id)).all()]
    if with_versions:
        d["versions"] = [version_out(v) for v in versions]
    return d


def linked_files(session: Session, target_type: str, target_id: int) -> List[Dict[str, Any]]:
    links = session.exec(select(FileLink).where(FileLink.target_type == target_type,
                                                FileLink.target_id == target_id)).all()
    out = []
    for l in links:
        f = session.get(LibraryFile, l.file_id)
        if f:
            out.append(file_out(session, f))
    return out


def set_links(session: Session, target_type: str, target_id: int, file_ids: List[int]) -> None:
    """Make exactly these files linked to the target."""
    existing = session.exec(select(FileLink).where(FileLink.target_type == target_type,
                                                   FileLink.target_id == target_id)).all()
    keep = set(file_ids)
    for l in existing:
        if l.file_id not in keep:
            session.delete(l)
    have = {l.file_id for l in existing}
    for fid in keep - have:
        if session.get(LibraryFile, fid):
            session.add(FileLink(file_id=fid, target_type=target_type, target_id=target_id))
    session.commit()


# ---------------- Storage ----------------

async def _store(upload: UploadFile, file_id: int, version: int) -> Dict[str, Any]:
    name = safe_name(upload.filename or "file")
    folder = files_dir() / str(file_id)
    folder.mkdir(parents=True, exist_ok=True)
    dest = folder / f"v{version}-{name}"
    limit = settings.MAX_UPLOAD_MB * 1024 * 1024
    h, size = hashlib.sha256(), 0
    with dest.open("wb") as out:
        while chunk := await upload.read(1024 * 1024):
            size += len(chunk)
            if size > limit:
                out.close()
                dest.unlink(missing_ok=True)
                raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                                    f"File is larger than {settings.MAX_UPLOAD_MB} MB")
            h.update(chunk)
            out.write(chunk)
    return {"filename": name, "stored_name": str(dest.relative_to(settings.upload_path).as_posix()),
            "size": size, "sha256": h.hexdigest(), "mime": upload.content_type}


def _extract_3mf_thumb(path: Path, version_id: int) -> Optional[str]:
    """Bambu Studio / Orca 3MF files carry plate preview PNGs."""
    try:
        with zipfile.ZipFile(path) as z:
            names = z.namelist()
            for candidate in ("Metadata/plate_1.png", "Metadata/thumbnail.png", "Thumbnails/thumbnail.png"):
                if candidate in names:
                    dest = thumbs_dir() / f"{version_id}.png"
                    dest.write_bytes(z.read(candidate))
                    return dest.name
            pngs = [n for n in names if n.lower().endswith(".png") and "thumb" in n.lower()]
            if pngs:
                dest = thumbs_dir() / f"{version_id}.png"
                dest.write_bytes(z.read(pngs[0]))
                return dest.name
    except (zipfile.BadZipFile, OSError, KeyError):
        return None
    return None


async def _save_thumb(upload: Optional[UploadFile], version_id: int) -> Optional[str]:
    if not upload:
        return None
    data = await upload.read(5 * 1024 * 1024 + 1)
    if len(data) > 5 * 1024 * 1024 or not data.startswith(b"\x89PNG"):
        return None
    dest = thumbs_dir() / f"{version_id}.png"
    dest.write_bytes(data)
    return dest.name


async def _add_version(session: Session, f: LibraryFile, upload: UploadFile, note: Optional[str],
                       thumbnail: Optional[UploadFile], user: User) -> FileVersion:
    last = session.exec(select(FileVersion).where(FileVersion.file_id == f.id)
                        .order_by(FileVersion.version.desc())).first()
    number = (last.version + 1) if last else 1
    info = await _store(upload, f.id, number)
    if last and last.sha256 == info["sha256"]:
        (settings.upload_path / info["stored_name"]).unlink(missing_ok=True)
        raise HTTPException(status.HTTP_409_CONFLICT, f"That's identical to version {last.version}.")
    v = FileVersion(file_id=f.id, version=number, note=note, uploaded_by=user.id, **info)
    session.add(v)
    session.commit()
    session.refresh(v)
    thumb = await _save_thumb(thumbnail, v.id)
    if not thumb and kind_for(v.filename) == "3mf":
        thumb = _extract_3mf_thumb(settings.upload_path / v.stored_name, v.id)
    if thumb:
        v.thumb_name = thumb
    f.current_version_id = v.id
    f.updated_at = now()
    if f.kind == "other":
        f.kind = kind_for(v.filename)
    session.add(v)
    session.add(f)
    session.commit()
    return v


# ---------------- Routes ----------------

@router.get("/files")
def list_files(q: Optional[str] = None, kind: Optional[str] = None, folder: Optional[str] = None,
               session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    query = select(LibraryFile).where(LibraryFile.is_demo == is_demo_mode(session))  # noqa: E712
    if kind:
        query = query.where(LibraryFile.kind == kind)
    if folder is not None:
        query = query.where(LibraryFile.folder == folder)
    rows = session.exec(query.order_by(LibraryFile.updated_at.desc())).all()
    if q:
        needle = q.lower()
        rows = [r for r in rows if needle in f"{r.name} {r.description or ''} {r.tags} {r.folder}".lower()]
    return [file_out(session, r) for r in rows]


@router.get("/folders")
def list_folders(session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    return sorted({f for f in session.exec(select(LibraryFile.folder).where(LibraryFile.is_demo == is_demo_mode(session))).all() if f})  # noqa: E712


@router.post("/files", status_code=201)
async def create_file(
    file: Optional[UploadFile] = File(None),
    thumbnail: Optional[UploadFile] = File(None),
    name: Optional[str] = Form(None),
    description: Optional[str] = Form(None),
    folder: str = Form(""),
    tags: str = Form(""),
    note: Optional[str] = Form(None),
    link_url: Optional[str] = Form(None),
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    require_writer(user)
    if not file and not link_url:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Upload a file or give a link.")
    if link_url and not re.match(r"^https?://", link_url):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Links must start with http:// or https://")
    display = (name or (Path(file.filename).stem if file and file.filename else "") or link_url or "Untitled").strip()
    f = LibraryFile(name=display, description=description, folder=folder.strip().strip("/"), tags=tags,
                    kind=kind_for(file.filename) if file and file.filename else "link",
                    link_url=link_url, created_by=user.id, is_demo=is_demo_mode(session))
    session.add(f)
    session.commit()
    session.refresh(f)
    if file:
        await _add_version(session, f, file, note or "First version", thumbnail, user)
        session.refresh(f)
    audit(session, user, "library.create", "library_file", f.id, f"{f.name} ({f.kind})")
    return file_out(session, f, with_versions=True)


@router.get("/files/{file_id}")
def get_file(file_id: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    f = session.get(LibraryFile, file_id)
    if not f:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")
    out = file_out(session, f, with_versions=True)
    # Friendly labels for what it's attached to
    labels = []
    for l in out["links"]:
        model = {"task": Task, "procedure": Procedure, "profile": PrintProfile, "print_log": PrintLog}[l["target_type"]]
        row = session.get(model, l["target_id"])
        if not row:
            continue
        if l["target_type"] == "task" and task_role(session, user, row) is None:
            continue
        labels.append({**l, "label": getattr(row, "title", None) or getattr(row, "name", "")})
    out["links"] = labels
    return out


class FileMeta(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    folder: Optional[str] = None
    tags: Optional[str] = None
    link_url: Optional[str] = None


@router.put("/files/{file_id}")
def update_file(file_id: int, body: FileMeta, session: Session = Depends(get_session),
                user: User = Depends(get_current_user)):
    require_writer(user)
    f = session.get(LibraryFile, file_id)
    if not f:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")
    for k, v in body.model_dump(exclude_unset=True).items():
        if k == "folder" and v is not None:
            v = v.strip().strip("/")
        setattr(f, k, v)
    f.updated_at = now()
    session.add(f)
    audit(session, user, "library.update", "library_file", f.id, f.name, commit=False)
    session.commit()
    return file_out(session, f, with_versions=True)


@router.post("/files/{file_id}/versions", status_code=201)
async def upload_version(file_id: int, file: UploadFile = File(...), thumbnail: Optional[UploadFile] = File(None),
                         note: Optional[str] = Form(None), session: Session = Depends(get_session),
                         user: User = Depends(get_current_user)):
    require_writer(user)
    f = session.get(LibraryFile, file_id)
    if not f:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")
    v = await _add_version(session, f, file, note, thumbnail, user)
    session.refresh(f)
    audit(session, user, "library.version_upload", "library_file", f.id, f"{f.name} v{v.version}")
    return file_out(session, f, with_versions=True)


@router.post("/files/{file_id}/versions/{version_id}/restore")
def restore_version(file_id: int, version_id: int, session: Session = Depends(get_session),
                    user: User = Depends(get_current_user)):
    require_writer(user)
    f = session.get(LibraryFile, file_id)
    v = session.get(FileVersion, version_id)
    if not f or not v or v.file_id != file_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Version not found")
    f.current_version_id = v.id
    f.updated_at = now()
    session.add(f)
    audit(session, user, "library.version_restore", "library_file", f.id, f"{f.name} -> v{v.version}", commit=False)
    session.commit()
    return file_out(session, f, with_versions=True)


@router.put("/versions/{version_id}/thumbnail")
async def put_thumbnail(version_id: int, thumbnail: UploadFile = File(...), session: Session = Depends(get_session),
                        user: User = Depends(get_current_user)):
    """The browser renders STL/OBJ previews and sends them here."""
    require_writer(user)
    v = session.get(FileVersion, version_id)
    if not v:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Version not found")
    name = await _save_thumb(thumbnail, v.id)
    if not name:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Thumbnail must be a PNG under 5 MB")
    v.thumb_name = name
    session.add(v)
    session.commit()
    return version_out(v)


@router.get("/versions/{version_id}/download")
def download_version(version_id: int, inline: bool = False, session: Session = Depends(get_session),
                     user: User = Depends(media_user)):
    v = session.get(FileVersion, version_id)
    if not v:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Version not found")
    path = (settings.upload_path / v.stored_name).resolve()
    if not str(path).startswith(str(settings.upload_path.resolve())) or not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File is missing on the server")
    return FileResponse(path, filename=v.filename, media_type=v.mime or "application/octet-stream",
                        content_disposition_type="inline" if inline else "attachment")


@router.get("/versions/{version_id}/thumb")
def thumb(version_id: int, session: Session = Depends(get_session), user: User = Depends(media_user)):
    v = session.get(FileVersion, version_id)
    if not v or not v.thumb_name:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No preview")
    return FileResponse(thumbs_dir() / v.thumb_name, media_type="image/png",
                        headers={"Cache-Control": "private, max-age=86400"})


@router.delete("/files/{file_id}/versions/{version_id}", status_code=204)
def delete_version(file_id: int, version_id: int, session: Session = Depends(get_session),
                   user: User = Depends(get_current_user)):
    f = session.get(LibraryFile, file_id)
    v = session.get(FileVersion, version_id)
    if not f or not v or v.file_id != file_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Version not found")
    if user.role != "admin" and f.created_by != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the owner or an admin can delete versions.")
    if f.current_version_id == v.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Make another version current before deleting this one.")
    (settings.upload_path / v.stored_name).unlink(missing_ok=True)
    if v.thumb_name:
        (thumbs_dir() / v.thumb_name).unlink(missing_ok=True)
    session.delete(v)
    session.commit()


@router.delete("/files/{file_id}", status_code=204)
def delete_file(file_id: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    f = session.get(LibraryFile, file_id)
    if not f:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")
    if user.role != "admin" and f.created_by != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the owner or an admin can delete this file.")
    for v in session.exec(select(FileVersion).where(FileVersion.file_id == file_id)).all():
        if v.thumb_name:
            (thumbs_dir() / v.thumb_name).unlink(missing_ok=True)
        session.delete(v)
    for l in session.exec(select(FileLink).where(FileLink.file_id == file_id)).all():
        session.delete(l)
    shutil.rmtree(files_dir() / str(file_id), ignore_errors=True)
    name = f.name
    session.delete(f)
    audit(session, user, "library.delete", "library_file", file_id, name, commit=False)
    session.commit()


class LinkIn(BaseModel):
    target_type: str
    target_id: int


@router.post("/files/{file_id}/links", status_code=201)
def add_link(file_id: int, body: LinkIn, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    if body.target_type not in TARGET_TYPES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown link target")
    if not session.get(LibraryFile, file_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")
    if body.target_type == "task":
        t = session.get(Task, body.target_id)
        if not t or task_role(session, user, t) is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found")
    exists = session.exec(select(FileLink).where(FileLink.file_id == file_id, FileLink.target_type == body.target_type,
                                                 FileLink.target_id == body.target_id)).first()
    if not exists:
        session.add(FileLink(file_id=file_id, target_type=body.target_type, target_id=body.target_id))
        session.commit()
    return {"ok": True}


@router.delete("/files/{file_id}/links/{target_type}/{target_id}", status_code=204)
def remove_link(file_id: int, target_type: str, target_id: int, session: Session = Depends(get_session),
                user: User = Depends(get_current_user)):
    require_writer(user)
    for l in session.exec(select(FileLink).where(FileLink.file_id == file_id, FileLink.target_type == target_type,
                                                 FileLink.target_id == target_id)).all():
        session.delete(l)
    session.commit()


@router.get("/linked")
def get_linked(target_type: str, target_id: int, session: Session = Depends(get_session),
               user: User = Depends(get_current_user)):
    if target_type == "task":
        t = session.get(Task, target_id)
        if not t or task_role(session, user, t) is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found")
    return linked_files(session, target_type, target_id)
