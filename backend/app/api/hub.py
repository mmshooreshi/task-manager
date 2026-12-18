"""Print hub: presets/profiles, procedures (with revision history), print logs, printers."""
import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Type
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlmodel import Session, SQLModel, select
from app.database import get_session
from app.models import User
from concurrent.futures import ThreadPoolExecutor
from app.hub_models import (
    FilamentSpool, PrintLog, PrintPlanItem, PrintProfile, Printer, Procedure, ProcedureRevision,
)
from app.api.deps import get_current_user, require_admin
from app.api.library import linked_files, media_user, set_links
from app.core.bambu_cloud import BambuCloudError, fetch_user_id, login as bambu_cloud_login
from app.core.link_fetcher import (
    _is_safe_public_url, extract_urls_from_text, fetch_model_metadata, parse_content_metadata,
)
from app.core.log_media import VALID_KINDS, delete_log_cached_photos, get_log_photo_bytes
from app.core.print_recorder import (
    dedupe_active_logs, dedupe_cloud_logs, is_backfill_complete, sync_printer_history, sync_printer_history_bg,
)
from app.core.printer_link import printers as printer_manager
from app.core.workspace import audit, is_demo_mode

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
    q = select(PrintProfile).where(PrintProfile.is_demo == is_demo_mode(session))  # noqa: E712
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
    row = PrintProfile(name=data["name"].strip(), created_by=user.id, updated_by=user.id, is_demo=is_demo_mode(session))
    _apply(row, data, PROFILE_FIELDS[1:])
    session.add(row)
    session.commit()
    session.refresh(row)
    if body.file_ids is not None:
        set_links(session, "profile", row.id, body.file_ids)
    audit(session, user, "profile.create", "profile", row.id, f"{row.name} ({row.kind})")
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
    audit(session, user, "profile.update", "profile", row.id, row.name)
    return _out(row, session, "profile")


@router.post("/profiles/{id}/duplicate", status_code=201)
def duplicate_profile(id: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    src = _get(session, PrintProfile, id)
    data = src.model_dump(exclude={"id", "created_at", "updated_at", "created_by", "updated_by", "is_favorite", "is_demo"})
    row = PrintProfile(**data, created_by=user.id, updated_by=user.id, is_demo=is_demo_mode(session))
    row.name = f"{src.name} (copy)"
    session.add(row)
    session.commit()
    session.refresh(row)
    audit(session, user, "profile.duplicate", "profile", row.id, f"{src.name} -> {row.name}")
    return _out(row, session, "profile")


@router.delete("/profiles/{id}", status_code=204)
def delete_profile(id: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    row = _get(session, PrintProfile, id)
    require_owner_or_admin(user, row.created_by)
    name = row.name
    set_links(session, "profile", id, [])
    session.delete(row)
    audit(session, user, "profile.delete", "profile", id, name, commit=False)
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
    q = select(Procedure).where(Procedure.is_demo == is_demo_mode(session))  # noqa: E712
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
                    tags=body.tags or "", created_by=user.id, updated_by=user.id, is_demo=is_demo_mode(session))
    session.add(row)
    session.commit()
    session.refresh(row)
    _snapshot(session, row, user)
    session.commit()
    if body.file_ids is not None:
        set_links(session, "procedure", row.id, body.file_ids)
    audit(session, user, "procedure.create", "procedure", row.id, f"{row.title} ({row.category})")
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
    audit(session, user, "procedure.update", "procedure", row.id, f"{row.title} (v{row.revision})")
    return get_procedure(id, session, user)


@router.delete("/procedures/{id}", status_code=204)
def delete_procedure(id: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    row = _get(session, Procedure, id)
    require_owner_or_admin(user, row.created_by)
    title = row.title
    for r in session.exec(select(ProcedureRevision).where(ProcedureRevision.procedure_id == id)).all():
        session.delete(r)
    set_links(session, "procedure", id, [])
    session.delete(row)
    audit(session, user, "procedure.delete", "procedure", id, title, commit=False)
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
    plan_item_id: Optional[int] = None
    file_ids: Optional[List[int]] = None


LOG_FIELDS = ["title", "printed_on", "printer_id", "outcome", "rating", "filament_profile_id", "process_profile_id",
              "material", "duration_min", "filament_g", "issues", "lessons", "tags", "task_id", "file_id", "plan_item_id"]


def _sync_plan_status_from_log(session: Session, plan_item_id: Optional[int], outcome: str) -> None:
    if not plan_item_id:
        return
    plan = session.get(PrintPlanItem, plan_item_id)
    if not plan:
        return
    if outcome == "in_progress" and plan.status != "printing":
        plan.status = "printing"
        plan.updated_at = now()
        session.add(plan)
    elif outcome == "success" and plan.status in ("planned", "printing", "postponed"):
        plan.status = "printed"
        plan.updated_at = now()
        session.add(plan)


def _validate_log(data: Dict[str, Any]):
    if "outcome" in data and data["outcome"] not in OUTCOMES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Outcome must be success, partial, failed or in_progress")
    if data.get("rating") is not None and not 1 <= data["rating"] <= 5:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Rating is 1 to 5")


@router.get("/logs")
def list_logs(outcome: Optional[str] = None, task_id: Optional[int] = None, plan_item_id: Optional[int] = None,
              session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    dedupe_active_logs(session)
    dedupe_cloud_logs(session)
    demo = is_demo_mode(session)
    if demo:
        q = select(PrintLog).where((PrintLog.is_demo == True) | (PrintLog.source != "manual"))  # noqa: E712
    else:
        q = select(PrintLog).where(PrintLog.is_demo == False)  # noqa: E712
    if outcome:
        q = q.where(PrintLog.outcome == outcome)
    if task_id:
        q = q.where(PrintLog.task_id == task_id)
    if plan_item_id:
        q = q.where(PrintLog.plan_item_id == plan_item_id)
    rows = session.exec(q.order_by(PrintLog.printed_on.desc(), PrintLog.id.desc())).all()
    return [_out(r, session, "print_log") for r in rows]


@router.get("/logs/delta")
def list_logs_delta(
    since: Optional[str] = None,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    """Return only PrintLog records modified after `since` plus active log IDs so cached clients stay fresh."""
    dedupe_active_logs(session)
    dedupe_cloud_logs(session)
    demo = is_demo_mode(session)
    if demo:
        base_q = select(PrintLog).where((PrintLog.is_demo == True) | (PrintLog.source != "manual"))  # noqa: E712
    else:
        base_q = select(PrintLog).where(PrintLog.is_demo == False)  # noqa: E712

    rows = session.exec(base_q.order_by(PrintLog.printed_on.desc(), PrintLog.id.desc())).all()
    all_ids = [r.id for r in rows if r.id is not None]

    since_dt: Optional[datetime] = None
    if since:
        raw_s = since.strip()
        if raw_s.endswith("Z"):
            raw_s = raw_s[:-1] + "+00:00"
        try:
            since_dt = datetime.fromisoformat(raw_s)
            if since_dt.tzinfo is None:
                since_dt = since_dt.replace(tzinfo=timezone.utc)
            else:
                since_dt = since_dt.astimezone(timezone.utc)
        except ValueError:
            since_dt = None

    if since_dt is not None:
        from datetime import timedelta

        cutoff = since_dt - timedelta(seconds=2)
        changed_rows = []
        for r in rows:
            if r.outcome == "in_progress":
                changed_rows.append(r)
                continue
            upd = r.updated_at
            if upd is not None:
                if upd.tzinfo is None:
                    upd = upd.replace(tzinfo=timezone.utc)
                else:
                    upd = upd.astimezone(timezone.utc)
                if upd >= cutoff:
                    changed_rows.append(r)
    else:
        changed_rows = rows

    return {
        "items": [_out(r, session, "print_log") for r in changed_rows],
        "ids": all_ids,
        "server_time": now().isoformat(),
    }


class BulkLinkLogsIn(BaseModel):
    log_ids: List[int]
    plan_item_id: Optional[int] = None


@router.post("/logs/bulk-link")
def bulk_link_logs(
    body: BulkLinkLogsIn,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    """Attach or detach multiple PrintLogs (e.g., multiple plates) to a single PrintPlanItem atomically."""
    require_writer(user)
    if not body.log_ids:
        return []
    if body.plan_item_id is not None:
        _get(session, PrintPlanItem, body.plan_item_id)
    rows = session.exec(select(PrintLog).where(PrintLog.id.in_(body.log_ids))).all()
    if not rows:
        return []
    best_outcome: Optional[str] = None
    ts = now()
    for row in rows:
        row.plan_item_id = body.plan_item_id
        row.updated_at = ts
        session.add(row)
        if row.outcome == "in_progress":
            best_outcome = "in_progress"
        elif row.outcome == "success" and best_outcome != "in_progress":
            best_outcome = "success"
    if body.plan_item_id is not None and best_outcome:
        _sync_plan_status_from_log(session, body.plan_item_id, best_outcome)
    audit(
        session,
        user,
        "print_log.bulk_link",
        "print_plan",
        body.plan_item_id,
        f"linked {len(rows)} logs",
        commit=False,
    )
    session.commit()
    return [_out(r, session, "print_log") for r in rows]


@router.post("/logs", status_code=201)
def create_log(body: PrintLogIn, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    data = body.model_dump(exclude_unset=True)
    if not (data.get("title") or "").strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Title is required")
    _validate_log(data)
    row = PrintLog(title=data["title"].strip(), created_by=user.id,
                   printed_on=data.get("printed_on") or now().date().isoformat(),
                   is_demo=is_demo_mode(session))
    _apply(row, data, LOG_FIELDS[1:])
    if not row.printed_on:
        row.printed_on = now().date().isoformat()
    session.add(row)
    _sync_plan_status_from_log(session, row.plan_item_id, row.outcome)
    session.commit()
    session.refresh(row)
    if body.file_ids is not None:
        set_links(session, "print_log", row.id, body.file_ids)
    audit(session, user, "print_log.create", "print_log", row.id, f"{row.title} ({row.outcome})")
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
    _sync_plan_status_from_log(session, row.plan_item_id, row.outcome)
    session.commit()
    session.refresh(row)
    if body.file_ids is not None:
        set_links(session, "print_log", row.id, body.file_ids)
    audit(session, user, "print_log.update", "print_log", row.id, row.title)
    return _out(row, session, "print_log")


@router.get("/logs/{id}/photo/{kind}")
def get_log_photo(
    id: int,
    kind: str,
    session: Session = Depends(get_session),
    user: User = Depends(media_user),
):
    if kind not in VALID_KINDS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Photo kind must be cover or snapshot")
    row = _get(session, PrintLog, id)
    res = get_log_photo_bytes(session, row, kind)
    if not res:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Photo unavailable")
    data, mime = res
    return Response(
        content=data,
        media_type=mime,
        headers={"Cache-Control": "private, max-age=604800"},
    )


@router.post("/logs/sync")
def sync_all_logs(
    limit: int = Query(50, ge=1, le=100),
    full: bool = Query(False),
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
    skipped = 0
    for p in cloud_printers:
        try:
            r = sync_printer_history(session, p, limit=limit, full=full)
            created += r["created"]
            updated += r["updated"]
            skipped += r.get("skipped", 0)
            results.append(r)
        except BambuCloudError as e:
            results.append({"printer_id": p.id, "error": str(e), "created": 0, "updated": 0, "skipped": 0, "total": 0})
    audit(session, user, "print_log.sync", detail=f"created={created}, updated={updated}, full={full}")
    return {"created": created, "updated": updated, "skipped": skipped, "results": results}


@router.delete("/logs/manual")
def clear_manual_logs(session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    rows = session.exec(
        select(PrintLog).where(PrintLog.source == "manual", PrintLog.is_demo == is_demo_mode(session))  # noqa: E712
    ).all()
    for row in rows:
        set_links(session, "print_log", row.id, [])
        session.delete(row)
    audit(session, admin, "print_log.clear_manual", detail=f"deleted={len(rows)}", commit=False)
    session.commit()
    return {"deleted": len(rows)}


@router.delete("/logs/{id}", status_code=204)
def delete_log(id: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    row = _get(session, PrintLog, id)
    require_owner_or_admin(user, row.created_by)
    title = row.title
    set_links(session, "print_log", id, [])
    session.delete(row)
    audit(session, user, "print_log.delete", "print_log", id, title, commit=False)
    session.commit()
    delete_log_cached_photos(id)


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


def _printer_out(p: Printer, is_admin: bool, session: Optional[Session] = None) -> Dict[str, Any]:
    d = p.model_dump(exclude={"access_code", "cloud_token"})
    d["has_access_code"] = bool(p.access_code)
    d["has_cloud_token"] = bool(p.cloud_token)
    d["backfill_complete"] = is_backfill_complete(session, p.id) if session is not None else False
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
    return [_printer_out(p, user.role == "admin", session) for p in session.exec(select(Printer).order_by(Printer.id)).all()]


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
    audit(session, admin, "printer.create", "printer", p.id, f"{p.name} ({p.connection_mode})")
    session.refresh(p)
    return _printer_out(p, True, session)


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
    audit(session, admin, "printer.update", "printer", p.id, f"{p.name} ({p.connection_mode})")
    session.refresh(p)
    return _printer_out(p, True, session)


@router.delete("/printers/{id}", status_code=204)
def delete_printer(id: int, session: Session = Depends(get_session), admin: User = Depends(require_admin)):
    p = _get(session, Printer, id)
    name = p.name
    printer_manager.remove(id)
    session.delete(p)
    audit(session, admin, "printer.delete", "printer", id, name, commit=False)
    session.commit()


@router.get("/printers/{id}/status")
def printer_status(id: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    p = _get(session, Printer, id)
    st = printer_manager.status(id)
    latest_log = session.exec(
        select(PrintLog)
        .where(PrintLog.printer_id == id, PrintLog.is_demo == False)  # noqa: E712
        .order_by(PrintLog.id.desc())
    ).first()
    active_count = len(
        session.exec(
            select(PrintLog.id).where(
                PrintLog.printer_id == id,
                PrintLog.outcome == "in_progress",
                PrintLog.is_demo == False,  # noqa: E712
            )
        ).all()
    )
    gs = ((st.get("status") or {}).get("gcode_state") or "").upper()
    out_of_sync_reason: Optional[str] = None
    if p.connect_enabled:
        if not st.get("connected"):
            out_of_sync_reason = st.get("error") or "MQTT stream disconnected"
        elif gs in ("RUNNING", "PREPARE", "PAUSE") and active_count == 0:
            out_of_sync_reason = "Printer is active on MQTT but no live log card exists yet"
        elif gs in ("IDLE", "FINISH", "FAILED") and active_count > 0:
            out_of_sync_reason = f"{active_count} log(s) still marked in_progress while printer is {gs}"
    st["sync_health"] = {
        "mode": p.connection_mode or "lan",
        "backfill_complete": is_backfill_complete(session, id),
        "active_log_count": active_count,
        "latest_log_title": latest_log.title if latest_log else None,
        "latest_log_outcome": latest_log.outcome if latest_log else None,
        "latest_log_updated_at": latest_log.updated_at.isoformat() if latest_log and latest_log.updated_at else None,
        "out_of_sync_reason": out_of_sync_reason,
    }
    return st


@router.post("/printers/{id}/retrigger")
def retrigger_printer_sync(
    id: int,
    full: bool = Query(False),
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    """Reconnect MQTT telemetry link, close stale in-progress logs, and sync Bambu Cloud history."""
    require_writer(user)
    p = _get(session, Printer, id)
    if p.connect_enabled:
        printer_manager.configure(p)
    closed_dupes = dedupe_active_logs(session, id) + dedupe_cloud_logs(session, id)
    cloud_res: Optional[Dict[str, Any]] = None
    if (p.connection_mode or "lan").lower() == "cloud" and p.cloud_token:
        try:
            cloud_res = sync_printer_history(session, p, limit=50, full=full)
        except BambuCloudError as e:
            cloud_res = {"printer_id": id, "error": str(e), "created": 0, "updated": 0, "skipped": 0}
    audit(session, user, "printer.retrigger", "printer", id, f"{p.name} (full={full})")
    st = printer_status(id, session, user)
    st["retrigger"] = {
        "mqtt_restarted": bool(p.connect_enabled),
        "deduped": closed_dupes,
        "cloud": cloud_res,
    }
    return st


def start_printer_links(session: Session) -> None:
    import threading
    for p in session.exec(select(Printer).where(Printer.connect_enabled == True)).all():  # noqa: E712
        printer_manager.configure(p)
        if (p.connection_mode or "lan").lower() == "cloud" and p.cloud_token:
            threading.Thread(target=sync_printer_history_bg, args=(p.id,), daemon=True).start()


# ---------------- Filament Inventory ----------------

class FilamentIn(BaseModel):
    name: Optional[str] = None
    brand: Optional[str] = None
    material: Optional[str] = None
    color_name: Optional[str] = None
    color_hex: Optional[str] = None
    initial_g: Optional[float] = None
    remaining_g: Optional[float] = None
    price: Optional[float] = None
    currency: Optional[str] = None
    purchased_on: Optional[str] = None
    vendor_name: Optional[str] = None
    vendor_phone: Optional[str] = None
    vendor_url: Optional[str] = None
    filament_code: Optional[str] = None
    printer_id: Optional[int] = None
    ams_unit: Optional[int] = None
    ams_slot: Optional[int] = None
    notes: Optional[str] = None
    is_archived: Optional[bool] = None


FILAMENT_FIELDS = [
    "name", "brand", "material", "color_name", "color_hex", "initial_g", "remaining_g",
    "price", "currency", "purchased_on", "vendor_name", "vendor_phone", "vendor_url",
    "filament_code", "printer_id", "ams_unit", "ams_slot", "notes", "is_archived",
]


@router.get("/filaments")
def list_filaments(
    include_archived: bool = False,
    session: Session = Depends(get_session),
    user: User = Depends(get_current_user),
):
    q = select(FilamentSpool).where(FilamentSpool.is_demo == is_demo_mode(session))  # noqa: E712
    if not include_archived:
        q = q.where(FilamentSpool.is_archived == False)  # noqa: E712
    rows = session.exec(q.order_by(FilamentSpool.ams_unit.asc(), FilamentSpool.ams_slot.asc(), FilamentSpool.id.desc())).all()
    return [r.model_dump() for r in rows]


@router.post("/filaments", status_code=201)
def create_filament(body: FilamentIn, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    data = body.model_dump(exclude_unset=True)
    name = (data.get("name") or f"{data.get('brand', '')} {data.get('material', 'PLA')} {data.get('color_name', '')}").strip() or "Filament Spool"
    row = FilamentSpool(name=name, is_demo=is_demo_mode(session))
    _apply(row, data, FILAMENT_FIELDS[1:])
    row.name = name
    if row.remaining_g < 0:
        row.remaining_g = 0.0
    session.add(row)
    session.commit()
    session.refresh(row)
    audit(session, user, "filament.create", "filament", row.id, f"{row.name} ({row.material} · {row.remaining_g}g)")
    session.refresh(row)
    return row.model_dump()


class FilamentBatchIn(BaseModel):
    spool: FilamentIn
    quantity: int = 1


@router.post("/filaments/batch", status_code=201)
def create_filament_batch(body: FilamentBatchIn, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    """Log buying 1..20 identical spools at once cleanly."""
    require_writer(user)
    qty = max(1, min(int(body.quantity or 1), 20))
    data = body.spool.model_dump(exclude_unset=True)
    base_name = (data.get("name") or f"{data.get('brand', '')} {data.get('material', 'PLA')} {data.get('color_name', '')}").strip() or "Filament Spool"
    demo = is_demo_mode(session)
    created: List[FilamentSpool] = []
    for idx in range(qty):
        label = f"{base_name} #{idx + 1}" if qty > 1 and "#" not in base_name else base_name
        row = FilamentSpool(name=label, is_demo=demo)
        _apply(row, data, FILAMENT_FIELDS[1:])
        row.name = label
        if row.remaining_g < 0:
            row.remaining_g = 0.0
        # Only first spool can sit in a specific AMS slot if user entered one; extras stay on shelf
        if idx > 0:
            row.ams_unit = None
            row.ams_slot = None
        session.add(row)
        created.append(row)
    session.flush()
    audit(session, user, "filament.batch_create", "filament", created[0].id, f"{base_name} x{qty}", commit=False)
    session.commit()
    for r in created:
        session.refresh(r)
    return [r.model_dump() for r in created]


@router.put("/filaments/{id}")
def update_filament(id: int, body: FilamentIn, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    row = _get(session, FilamentSpool, id)
    old_g = row.remaining_g
    data = body.model_dump(exclude_unset=True)
    _apply(row, data, FILAMENT_FIELDS)
    if row.remaining_g < 0:
        row.remaining_g = 0.0
    row.updated_at = now()
    session.add(row)
    detail = f"{row.name}"
    if old_g != row.remaining_g:
        detail += f" ({old_g}g -> {row.remaining_g}g)"
    audit(session, user, "filament.update", "filament", row.id, detail, commit=False)
    session.commit()
    session.refresh(row)
    return row.model_dump()


@router.delete("/filaments/{id}", status_code=204)
def delete_filament(id: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    row = _get(session, FilamentSpool, id)
    name = row.name
    session.delete(row)
    audit(session, user, "filament.delete", "filament", id, name, commit=False)
    session.commit()


@router.post("/filaments/sync-ams")
def sync_filaments_from_ams(session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    """Read live AMS trays from connected printers and upsert matching FilamentSpool entries."""
    require_writer(user)
    printers = session.exec(select(Printer).order_by(Printer.id)).all()
    created, updated = 0, 0
    seen_slots = []
    for p in printers:
        st = printer_manager.status(p.id)
        trays = (st.get("status") or {}).get("ams") or []
        for t in trays:
            try:
                unit = int(t.get("unit", 0))
                slot = int(t.get("slot", 0))
            except (TypeError, ValueError):
                continue
            seen_slots.append((p.id, unit, slot))
            mat = str(t.get("type") or "PLA").strip()
            brand_name = str(t.get("name") or mat).strip()
            color_hex = str(t.get("color") or "#94a3b8").strip()
            remain_pct = t.get("remain")
            existing = session.exec(
                select(FilamentSpool).where(
                    FilamentSpool.printer_id == p.id,
                    FilamentSpool.ams_unit == unit,
                    FilamentSpool.ams_slot == slot,
                    FilamentSpool.is_archived == False,  # noqa: E712
                    FilamentSpool.is_demo == is_demo_mode(session),  # noqa: E712
                )
            ).first()
            if existing:
                existing.material = mat
                existing.color_hex = color_hex
                if isinstance(remain_pct, (int, float)) and 0 <= remain_pct <= 100:
                    existing.remaining_g = round((existing.initial_g or 1000.0) * (remain_pct / 100.0), 1)
                existing.updated_at = now()
                session.add(existing)
                updated += 1
            else:
                init_g = 1000.0
                rem_g = round(init_g * (remain_pct / 100.0), 1) if isinstance(remain_pct, (int, float)) and 0 <= remain_pct <= 100 else init_g
                row = FilamentSpool(
                    name=f"{brand_name} (AMS {unit + 1} · Slot {slot + 1})",
                    brand="Bambu Lab" if "bambu" in brand_name.lower() else "",
                    material=mat,
                    color_hex=color_hex,
                    initial_g=init_g,
                    remaining_g=rem_g,
                    printer_id=p.id,
                    ams_unit=unit,
                    ams_slot=slot,
                    is_demo=is_demo_mode(session),
                )
                session.add(row)
                created += 1
    session.commit()
    audit(session, user, "filament.sync_ams", detail=f"slots={len(seen_slots)}, created={created}, updated={updated}")
    return {"created": created, "updated": updated, "slots_detected": len(seen_slots)}


# ---------------- Print Planner / Calendar ----------------

PLAN_STATUSES = {"planned", "printing", "printed", "postponed", "skipped"}


class PlanItemIn(BaseModel):
    title: Optional[str] = None
    group_name: Optional[str] = None
    source_url: Optional[str] = None
    image_url: Optional[str] = None
    image_candidates: Optional[List[str]] = None
    scheduled_date: Optional[str] = None
    scheduled_time: Optional[str] = None
    order_index: Optional[int] = None
    status: Optional[str] = None
    postponed_to: Optional[str] = None
    est_duration_min: Optional[int] = None
    est_filament_g: Optional[float] = None
    material: Optional[str] = None
    color_hex: Optional[str] = None
    spool_id: Optional[int] = None
    printer_id: Optional[int] = None
    notes: Optional[str] = None


class FetchUrlIn(BaseModel):
    url: str


class BatchFetchIn(BaseModel):
    text: Optional[str] = None
    urls: Optional[List[str]] = None


class ParseContentIn(BaseModel):
    url: str = ""
    content: str


class PlanReorderEntry(BaseModel):
    id: int
    scheduled_date: Optional[str] = None
    order_index: int = 0


PLAN_FIELDS = [
    "title", "group_name", "source_url", "image_url", "scheduled_date", "scheduled_time",
    "order_index", "status", "postponed_to", "est_duration_min", "est_filament_g",
    "material", "color_hex", "spool_id", "printer_id", "notes",
]


def _plan_out(row: PrintPlanItem) -> Dict[str, Any]:
    d = row.model_dump()
    raw_c = d.pop("image_candidates_json", "[]")
    try:
        cands = json.loads(raw_c or "[]")
        d["image_candidates"] = cands if isinstance(cands, list) else []
    except ValueError:
        d["image_candidates"] = []
    return d


@router.get("/plan")
def list_plan_items(session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    rows = session.exec(
        select(PrintPlanItem)
        .where(PrintPlanItem.is_demo == is_demo_mode(session))  # noqa: E712
        .order_by(
            PrintPlanItem.scheduled_date.asc(),
            PrintPlanItem.order_index.asc(),
            PrintPlanItem.id.desc(),
        )
    ).all()
    return [_plan_out(r) for r in rows]


@router.post("/plan/fetch-url")
def fetch_plan_url(body: FetchUrlIn, user: User = Depends(get_current_user)):
    require_writer(user)
    return fetch_model_metadata(body.url)


@router.post("/plan/parse-content")
def parse_plan_content(body: ParseContentIn, user: User = Depends(get_current_user)):
    require_writer(user)
    return parse_content_metadata(body.url, body.content)


@router.get("/plan/proxy-image")
def proxy_plan_image(url: str = Query(...), user: User = Depends(get_current_user)):
    """Fetch a public image URL server-side so browser canvas cropping never fails on CORS."""
    import ssl
    import urllib.request

    require_writer(user)
    if not _is_safe_public_url(url):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid or non-public image URL.")
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
            "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=10, context=ssl.create_default_context()) as resp:
            ctype = (resp.headers.get("Content-Type") or "application/octet-stream").split(";")[0].strip().lower()
            if not ctype.startswith("image/"):
                raise HTTPException(status.HTTP_400_BAD_REQUEST, "URL did not return an image.")
            data = resp.read(3_500_000)
            return Response(
                content=data,
                media_type=ctype,
                headers={"Cache-Control": "private, max-age=300"},
            )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Could not fetch image: {e}")


@router.post("/plan/batch-fetch")
def batch_fetch_plan_urls(body: BatchFetchIn, user: User = Depends(get_current_user)):
    require_writer(user)
    urls = list(body.urls or [])
    if body.text:
        urls.extend(extract_urls_from_text(body.text, limit=20))
    # deduplicate preserving order
    dedup: List[str] = []
    seen = set()
    for u in urls:
        u = u.strip()
        if u and u not in seen:
            seen.add(u)
            dedup.append(u)
            if len(dedup) >= 20:
                break
    if not dedup:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No valid http(s) links found.")
    with ThreadPoolExecutor(max_workers=min(6, len(dedup))) as pool:
        results = list(pool.map(fetch_model_metadata, dedup))
    return {"items": results}


@router.post("/plan", status_code=201)
def create_plan_item(body: PlanItemIn, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    data = body.model_dump(exclude_unset=True)
    title = (data.get("title") or "").strip()
    if not title:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Title is required")
    if "status" in data and data["status"] not in PLAN_STATUSES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid plan status")
    cands = data.pop("image_candidates", None)
    row = PrintPlanItem(title=title, created_by=user.id, is_demo=is_demo_mode(session))
    _apply(row, data, PLAN_FIELDS[1:])
    row.title = title
    if cands is not None:
        row.image_candidates_json = json.dumps(cands[:20])
    session.add(row)
    session.commit()
    session.refresh(row)
    audit(session, user, "plan.create", "plan", row.id, f"{row.title} ({row.scheduled_date or 'queue'})")
    session.refresh(row)
    return _plan_out(row)


@router.post("/plan/batch-create", status_code=201)
def batch_create_plan_items(items: List[PlanItemIn], session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    created: List[PrintPlanItem] = []
    demo = is_demo_mode(session)
    for idx, body in enumerate(items[:50]):
        data = body.model_dump(exclude_unset=True)
        title = (data.get("title") or "Untitled print").strip()
        cands = data.pop("image_candidates", None)
        row = PrintPlanItem(title=title, created_by=user.id, order_index=idx, is_demo=demo)
        _apply(row, data, PLAN_FIELDS[1:])
        row.title = title
        if cands is not None:
            row.image_candidates_json = json.dumps(cands[:20])
        session.add(row)
        created.append(row)
    session.commit()
    audit(session, user, "plan.batch_create", detail=f"count={len(created)}")
    for r in created:
        session.refresh(r)
    return [_plan_out(r) for r in created]


@router.put("/plan/{id}")
def update_plan_item(id: int, body: PlanItemIn, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    row = _get(session, PrintPlanItem, id)
    prev_status, prev_date = row.status, row.scheduled_date
    data = body.model_dump(exclude_unset=True)
    if "status" in data and data["status"] not in PLAN_STATUSES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid plan status")
    cands = data.pop("image_candidates", None)
    _apply(row, data, PLAN_FIELDS)
    if cands is not None:
        row.image_candidates_json = json.dumps(cands[:20])
    # If postponed with a new date, also move it onto that date if scheduled_date wasn't explicitly changed
    if row.status == "postponed" and row.postponed_to and "scheduled_date" not in data:
        row.scheduled_date = row.postponed_to
    # Auto-deduct filament from linked spool when transitioning to printed
    if prev_status != "printed" and row.status == "printed" and row.spool_id and row.est_filament_g:
        spool = session.get(FilamentSpool, row.spool_id)
        if spool:
            spool.remaining_g = max(0.0, round((spool.remaining_g or 0.0) - float(row.est_filament_g), 1))
            spool.updated_at = now()
            session.add(spool)
    row.updated_at = now()
    session.add(row)
    diff = []
    if prev_status != row.status:
        diff.append(f"status: {prev_status} -> {row.status}")
    if prev_date != row.scheduled_date:
        diff.append(f"date: {prev_date or 'queue'} -> {row.scheduled_date or 'queue'}")
    diff_str = f" ({', '.join(diff)})" if diff else ""
    audit(session, user, "plan.update", "plan", row.id, f"{row.title}{diff_str}", commit=False)
    session.commit()
    session.refresh(row)
    return _plan_out(row)


@router.post("/plan/reorder")
def reorder_plan_items(entries: List[PlanReorderEntry], session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    for e in entries:
        row = session.get(PrintPlanItem, e.id)
        if row:
            row.scheduled_date = e.scheduled_date or None
            row.order_index = e.order_index
            row.updated_at = now()
            session.add(row)
    audit(session, user, "plan.reorder", detail=f"updated={len(entries)}", commit=False)
    session.commit()
    return {"ok": True, "updated": len(entries)}


@router.delete("/plan/{id}", status_code=204)
def delete_plan_item(id: int, session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    require_writer(user)
    row = _get(session, PrintPlanItem, id)
    title = row.title
    linked = session.exec(select(PrintLog).where(PrintLog.plan_item_id == id)).all()
    for lg in linked:
        lg.plan_item_id = None
        session.add(lg)
    session.delete(row)
    audit(session, user, "plan.delete", "plan", id, title, commit=False)
    session.commit()


# ---------------- Overview ----------------

@router.get("/summary")
def summary(session: Session = Depends(get_session), user: User = Depends(get_current_user)):
    demo = is_demo_mode(session)
    if demo:
        logs = session.exec(select(PrintLog).where((PrintLog.is_demo == True) | (PrintLog.source != "manual"))).all()  # noqa: E712
    else:
        logs = session.exec(select(PrintLog).where(PrintLog.is_demo == False)).all()  # noqa: E712
    done = [l for l in logs if l.outcome in ("success", "partial", "failed")]
    ok = sum(1 for l in done if l.outcome == "success")
    return {
        "profiles": len(session.exec(select(PrintProfile.id).where(PrintProfile.is_demo == demo)).all()),  # noqa: E712
        "procedures": len(session.exec(select(Procedure.id).where(Procedure.is_demo == demo)).all()),  # noqa: E712
        "logs": len(logs),
        "success_rate": round(ok / len(done) * 100) if done else None,
        "filament_g": round(sum(l.filament_g or 0 for l in logs), 1),
        "print_hours": round(sum(l.duration_min or 0 for l in logs) / 60, 1),
    }
