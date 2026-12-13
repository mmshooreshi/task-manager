"""Print hub: presets/profiles, procedures (with revision history), print logs, printers."""
import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Type
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlmodel import Session, SQLModel, select
from app.database import get_session
from app.models import User
from app.hub_models import PrintLog, PrintProfile, Printer, Procedure, ProcedureRevision
from app.api.deps import get_current_user, require_admin
from app.api.library import linked_files, set_links
from app.core.bambu_cloud import BambuCloudError, fetch_user_id, login as bambu_cloud_login
from app.core.print_recorder import sync_printer_history, sync_printer_history_bg
from app.core.printer_link import printers as printer_manager

router = APIRouter(prefix="/hub", tags=["print hub"])

PROFILE_KINDS = {"filament", "process", "machine"}
PROCEDURE_CATEGORIES = {"calibration", "maintenance", "workflow", "troubleshooting", "material", "safety"}
OUTCOMES = {"success", "partial", "failed", "in_progress"}


def now():
    return datetime.now(timezone.utc)


def require_writer(user: User) -> None:
    if user.role not in ("admin", "member"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Viewers can read the print hub but not change it.")


def require_owner_or_admin(user: User, created_by: Optional[int]) -> None:
    if user.role != "admin" and created_by != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the author or an admin can delete this.")


def _json(v: Any) -> str:
    if v is None:
        return "{}"
    if isinstance(v, str):
        try:
            json.loads(v)
            return v
        except ValueError:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "settings must be JSON")
    return json.dumps(v)


def _out(row: SQLModel, session: Session, target_type: str) -> Dict[str, Any]:
    session.refresh(row)  # set_links() commits, which expires the row
    d = row.model_dump()
    if "settings_json" in d:
        try:
            d["settings"] = json.loads(d.pop("settings_json") or "{}")
        except ValueError:
            d["settings"] = {}
    if "raw_cloud_json" in d:
        raw_str = d.pop("raw_cloud_json") or "{}"
        try:
            d["raw_cloud"] = json.loads(raw_str)
        except ValueError:
            d["raw_cloud"] = {}
        d["has_raw_cloud"] = bool(d["raw_cloud"])
    d["files"] = linked_files(session, target_type, row.id)
    return d


def _get(session: Session, model: Type[SQLModel], id: int):
    row = session.get(model, id)
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    return row


def _apply(row: SQLModel, data: Dict[str, Any], allowed: List[str]) -> None:
    for k in allowed:
        if k in data:
            setattr(row, k, data[k])
    if "settings" in data:
        row.settings_json = _json(data["settings"])


# ---------------- Profiles / presets ----------------

class ProfileIn(BaseModel):
    name: Optional[str] = None
    kind: Optional[str] = None
    material: Optional[str] = None
    brand: Optional[str] = None
    color: Optional[str] = None
    nozzle: Optional[str] = None
    plate: Optional[str] = None
    settings: Optional[Dict[str, Any]] = None
    notes: Optional[str] = None
    tags: Optional[str] = None
    is_favorite: Optional[bool] = None
    file_ids: Optional[List[int]] = None


PROFILE_FIELDS = ["name", "kind", "material", "brand", "color", "nozzle", "plate", "notes", "tags", "is_favorite"]


@router.get("/profiles")
def list_profiles(kind: Optional[str] = None, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    q = select(PrintProfile)
    if kind:
        q = q.where(PrintProfile.kind == kind)
    rows = session.exec(q.order_by(PrintProfile.is_favorite.desc(), PrintProfile.name)).all()
    return [_out(r, session, "profile") for r in rows]


@router.post("/profiles", status_code=201)
def create_profile(body: ProfileIn, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    data = body.model_dump(exclude_unset=True)
    if not (data.get("name") or "").strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Name is required")
    if data.get("kind", "filament") not in PROFILE_KINDS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Kind must be filament, process or machine")
    row = PrintProfile(name=data["name"].strip(), created_by=user.id, updated_by=user.id)
    _apply(row, data, PROFILE_FIELDS[1:])
    session.add(row)
    session.commit()
    session.refresh(row)
    if body.file_ids is not None:
        set_links(session, "profile", row.id, body.file_ids)
    return _out(row, session, "profile")


@router.put("/profiles/{id}")
def update_profile(id: int, body: ProfileIn, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    row = _get(session, PrintProfile, id)
    data = body.model_dump(exclude_unset=True)
    if "kind" in data and data["kind"] not in PROFILE_KINDS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Kind must be filament, process or machine")
    _apply(row, data, PROFILE_FIELDS)
    row.updated_by, row.updated_at = user.id, now()
    session.add(row)
    session.commit()
    session.refresh(row)
    if body.file_ids is not None:
        set_links(session, "profile", row.id, body.file_ids)
    return _out(row, session, "profile")


@router.post("/profiles/{id}/duplicate", status_code=201)
def duplicate_profile(id: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    src = _get(session, PrintProfile, id)
    data = src.model_dump(exclude={"id", "created_at", "updated_at", "created_by", "updated_by", "is_favorite"})
    row = PrintProfile(**data, created_by=user.id, updated_by=user.id)
    row.name = f"{src.name} (copy)"
    session.add(row)
    session.commit()
    session.refresh(row)
    return _out(row, session, "profile")


@router.delete("/profiles/{id}", status_code=204)
def delete_profile(id: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    row = _get(session, PrintProfile, id)
    require_owner_or_admin(user, row.created_by)
    set_links(session, "profile", id, [])
    session.delete(row)
    session.commit()


# ---------------- Procedures ----------------

class ProcedureIn(BaseModel):
    title: Optional[str] = None
    category: Optional[str] = None
    summary: Optional[str] = None
    body: Optional[str] = None
    tags: Optional[str] = None
    file_ids: Optional[List[int]] = None


@router.get("/procedures")
def list_procedures(category: Optional[str] = None, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    q = select(Procedure)
    if category:
        q = q.where(Procedure.category == category)
    return [_out(r, session, "procedure") for r in session.exec(q.order_by(Procedure.updated_at.desc())).all()]


@router.get("/procedures/{id}")
def get_procedure(id: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    row = _get(session, Procedure, id)
    out = _out(row, session, "procedure")
    revs = session.exec(select(ProcedureRevision).where(ProcedureRevision.procedure_id == id)
                        .order_by(ProcedureRevision.revision.desc())).all()
    out["revisions"] = [{"revision": r.revision, "title": r.title, "edited_by": r.edited_by,
                         "created_at": r.created_at} for r in revs]
    return out


@router.get("/procedures/{id}/revisions/{rev}")
def get_revision(id: int, rev: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    r = session.exec(select(ProcedureRevision).where(
        ProcedureRevision.procedure_id == id, ProcedureRevision.revision == rev)).first()
    if not r:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Revision not found")
    return r


def _snapshot(session: Session, row: Procedure, user: User):
    session.add(ProcedureRevision(procedure_id=row.id, revision=row.revision, title=row.title,
                                  body=row.body, edited_by=user.id))


@router.post("/procedures", status_code=201)
def create_procedure(body: ProcedureIn, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    if not (body.title or "").strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Title is required")
    cat = body.category or "workflow"
    if cat not in PROCEDURE_CATEGORIES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown category")
    row = Procedure(title=body.title.strip(), category=cat, summary=body.summary, body=body.body or "",
                    tags=body.tags or "", created_by=user.id, updated_by=user.id)
    session.add(row)
    session.commit()
    session.refresh(row)
    _snapshot(session, row, user)
    session.commit()
    if body.file_ids is not None:
        set_links(session, "procedure", row.id, body.file_ids)
    return get_procedure(row.id, session, user)


@router.put("/procedures/{id}")
def update_procedure(id: int, body: ProcedureIn, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    row = _get(session, Procedure, id)
    data = body.model_dump(exclude_unset=True)
    if "category" in data and data["category"] not in PROCEDURE_CATEGORIES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown category")
    content_changed = (("body" in data and data["body"] != row.body) or
                       ("title" in data and data["title"] != row.title))
    _apply(row, data, ["title", "category", "summary", "body", "tags"])
    row.updated_by, row.updated_at = user.id, now()
    if content_changed:
        row.revision += 1
        _snapshot(session, row, user)
    session.add(row)
    session.commit()
    if body.file_ids is not None:
        set_links(session, "procedure", row.id, body.file_ids)
    return get_procedure(id, session, user)


@router.delete("/procedures/{id}", status_code=204)
def delete_procedure(id: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    row = _get(session, Procedure, id)
    require_owner_or_admin(user, row.created_by)
    for r in session.exec(select(ProcedureRevision).where(ProcedureRevision.procedure_id == id)).all():
        session.delete(r)
    set_links(session, "procedure", id, [])
    session.delete(row)
    session.commit()


# ---------------- Print logs ----------------

class PrintLogIn(BaseModel):
    title: Optional[str] = None
    printed_on: Optional[str] = None
    printer_id: Optional[int] = None
    outcome: Optional[str] = None
    rating: Optional[int] = None
    filament_profile_id: Optional[int] = None
    process_profile_id: Optional[int] = None
    material: Optional[str] = None
    duration_min: Optional[int] = None
    filament_g: Optional[float] = None
    settings: Optional[Dict[str, Any]] = None
    issues: Optional[str] = None
    lessons: Optional[str] = None
    tags: Optional[str] = None
    task_id: Optional[int] = None
    file_id: Optional[int] = None
    file_ids: Optional[List[int]] = None


LOG_FIELDS = ["title", "printed_on", "printer_id", "outcome", "rating", "filament_profile_id", "process_profile_id",
              "material", "duration_min", "filament_g", "issues", "lessons", "tags", "task_id", "file_id"]


def _validate_log(data: Dict[str, Any]):
    if "outcome" in data and data["outcome"] not in OUTCOMES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Outcome must be success, partial, failed or in_progress")
    if data.get("rating") is not None and not 1 <= data["rating"] <= 5:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Rating is 1 to 5")


@router.get("/logs")
def list_logs(outcome: Optional[str] = None, task_id: Optional[int] = None,
              session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    q = select(PrintLog)
    if outcome:
        q = q.where(PrintLog.outcome == outcome)
    if task_id:
        q = q.where(PrintLog.task_id == task_id)
    rows = session.exec(q.order_by(PrintLog.printed_on.desc(), PrintLog.id.desc())).all()
    return [_out(r, session, "print_log") for r in rows]


@router.post("/logs", status_code=201)
def create_log(body: PrintLogIn, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    data = body.model_dump(exclude_unset=True)
    if not (data.get("title") or "").strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Title is required")
    _validate_log(data)
    row = PrintLog(title=data["title"].strip(), created_by=user.id,
                   printed_on=data.get("printed_on") or now().date().isoformat())
    _apply(row, data, LOG_FIELDS[1:])
    if not row.printed_on:
        row.printed_on = now().date().isoformat()
    session.add(row)
    session.commit()
    session.refresh(row)
    if body.file_ids is not None:
        set_links(session, "print_log", row.id, body.file_ids)
    return _out(row, session, "print_log")


@router.put("/logs/{id}")
def update_log(id: int, body: PrintLogIn, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    row = _get(session, PrintLog, id)
    data = body.model_dump(exclude_unset=True)
    _validate_log(data)
    _apply(row, data, LOG_FIELDS)
    row.updated_at = now()
    session.add(row)
    session.commit()
    session.refresh(row)
    if body.file_ids is not None:
        set_links(session, "print_log", row.id, body.file_ids)
    return _out(row, session, "print_log")


@router.post("/logs/sync")
def sync_all_logs(
    limit: int = Query(50, ge=1, le=100),
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    require_writer(user)
    cloud_printers = [
        p for p in session.exec(select(Printer)).all()
        if (p.connection_mode or "lan").lower() == "cloud" and p.cloud_token
    ]
    if not cloud_printers:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No Bambu Cloud printer configured.")
    results = []
    created = 0
    updated = 0
    for p in cloud_printers:
        try:
            r = sync_printer_history(session, p, limit=limit)
            created += r["created"]
            updated += r["updated"]
            results.append(r)
        except BambuCloudError as e:
            results.append({"printer_id": p.id, "error": str(e), "created": 0, "updated": 0, "total": 0})
    return {"created": created, "updated": updated, "results": results}


@router.delete("/logs/manual")
def clear_manual_logs(session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    rows = session.exec(select(PrintLog).where(PrintLog.source == "manual")).all()
    for row in rows:
        set_links(session, "print_log", row.id, [])
        session.delete(row)
    session.commit()
    return {"deleted": len(rows)}


@router.delete("/logs/{id}", status_code=204)
def delete_log(id: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    row = _get(session, PrintLog, id)
    require_owner_or_admin(user, row.created_by)
    set_links(session, "print_log", id, [])
    session.delete(row)
    session.commit()


# ---------------- Printers ----------------

class PrinterIn(BaseModel):
    name: Optional[str] = None
    model: Optional[str] = None
    connection_mode: Optional[str] = None   # lan | cloud
    host: Optional[str] = None
    serial: Optional[str] = None
    access_code: Optional[str] = None       # write-only (LAN)
    cloud_region: Optional[str] = None      # global | cn
    cloud_user_id: Optional[str] = None
    cloud_token: Optional[str] = None       # write-only (Cloud JWT)
    connect_enabled: Optional[bool] = None
    notes: Optional[str] = None


class BambuLoginIn(BaseModel):
    email: str
    password: str
    region: str = "global"
    code: Optional[str] = None
    tfa_key: Optional[str] = None


def _printer_out(p: Printer, is_admin: bool) -> Dict[str, Any]:
    d = p.model_dump(exclude={"access_code", "cloud_token"})
    d["has_access_code"] = bool(p.access_code)
    d["has_cloud_token"] = bool(p.cloud_token)
    if not is_admin:
        d.pop("host", None)
        d.pop("serial", None)
        d.pop("cloud_user_id", None)
    return d


def _prepare_printer_data(data: Dict[str, Any], current: Optional[Printer] = None) -> Dict[str, Any]:
    if "connection_mode" in data:
        mode = (data["connection_mode"] or "lan").lower()
        if mode not in ("lan", "cloud"):
            raise HTTPException(400, "connection_mode must be 'lan' or 'cloud'")
        data["connection_mode"] = mode
    if "cloud_region" in data:
        region = (data["cloud_region"] or "global").lower()
        if region not in ("global", "cn"):
            raise HTTPException(400, "cloud_region must be 'global' or 'cn'")
        data["cloud_region"] = region
    if data.get("access_code") == "":
        data.pop("access_code")  # empty field in the form means "keep the current code"
    if data.get("cloud_token") == "":
        data.pop("cloud_token")  # empty field in the form means "keep the current token"
    # If a cloud token is supplied without a user ID, extract the UID automatically.
    token = (data.get("cloud_token") or "").strip()
    existing_uid = current.cloud_user_id if current else None
    uid = (data.get("cloud_user_id") if "cloud_user_id" in data else existing_uid) or ""
    if token and not uid.strip():
        region = data.get("cloud_region") or (current.cloud_region if current else "global")
        resolved = fetch_user_id(token, region=region)
        if resolved:
            data["cloud_user_id"] = resolved
    return data


@router.get("/printers")
def list_printers(session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    return [_printer_out(p, user.role == "admin") for p in session.exec(select(Printer).order_by(Printer.id)).all()]


@router.post("/printers/bambu-login")
def bambu_login(body: BambuLoginIn, admin: User = Depends(require_admin)):
    try:
        return bambu_cloud_login(
            email=body.email,
            password=body.password,
            region=body.region,
            code=body.code,
            tfa_key=body.tfa_key,
        )
    except BambuCloudError as e:
        raise HTTPException(400, str(e))


@router.post("/printers", status_code=201)
def create_printer(body: PrinterIn, session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    p = Printer(name=(body.name or "P2S").strip())
    data = _prepare_printer_data(body.model_dump(exclude_unset=True))
    _apply(p, data, [
        "model", "connection_mode", "host", "serial", "access_code",
        "cloud_region", "cloud_user_id", "cloud_token", "connect_enabled", "notes",
    ])
    session.add(p)
    session.commit()
    session.refresh(p)
    printer_manager.configure(p)
    return _printer_out(p, True)


@router.put("/printers/{id}")
def update_printer(id: int, body: PrinterIn, session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    p = _get(session, Printer, id)
    data = _prepare_printer_data(body.model_dump(exclude_unset=True), current=p)
    _apply(p, data, [
        "name", "model", "connection_mode", "host", "serial", "access_code",
        "cloud_region", "cloud_user_id", "cloud_token", "connect_enabled", "notes",
    ])
    session.add(p)
    session.commit()
    session.refresh(p)
    printer_manager.configure(p)
    return _printer_out(p, True)


@router.delete("/printers/{id}", status_code=204)
def delete_printer(id: int, session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    p = _get(session, Printer, id)
    printer_manager.remove(id)
    session.delete(p)
    session.commit()


@router.get("/printers/{id}/status")
def printer_status(id: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    _get(session, Printer, id)
    return printer_manager.status(id)


def start_printer_links(session: Session) -> None:
    import threading
    for p in session.exec(select(Printer).where(Printer.connect_enabled == True)).all():  # noqa: E712
        printer_manager.configure(p)
        if (p.connection_mode or "lan").lower() == "cloud" and p.cloud_token:
            threading.Thread(target=sync_printer_history_bg, args=(p.id,), daemon=True).start()


# ---------------- Overview ----------------

@router.get("/summary")
def summary(session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    logs = session.exec(select(PrintLog)).all()
    done = [l for l in logs if l.outcome in ("success", "partial", "failed")]
    ok = sum(1 for l in done if l.outcome == "success")
    return {
        "profiles": len(session.exec(select(PrintProfile.id)).all()),
        "procedures": len(session.exec(select(Procedure.id)).all()),
        "logs": len(logs),
        "success_rate": round(ok / len(done) * 100) if done else None,
        "filament_g": round(sum(l.filament_g or 0 for l in logs), 1),
        "print_hours": round(sum(l.duration_min or 0 for l in logs) / 60, 1),
    }
