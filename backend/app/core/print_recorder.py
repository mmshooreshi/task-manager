"""Automatic print job logging from Bambu MQTT telemetry and Cloud task history."""
import json
import logging
import os
import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from sqlmodel import Session, select

from app.core import bambu_cloud
from app.core.log_media import cache_logs_photos_bg
from app.database import engine
from app.hub_models import FilamentSpool, Printer, PrintLog
from app.models import AppSetting

log = logging.getLogger("wandos.recorder")

_ACTIVE_STATES = {"PREPARE", "RUNNING", "PAUSE", "SLICING"}
_DONE_STATES = {"FINISH": "success", "FAILED": "failed"}

# Throttle DB writes per printer while a job is actively running.
_last_write_lock = threading.Lock()
_sync_locks_guard = threading.Lock()
_printer_sync_locks: Dict[int, threading.Lock] = {}
_last_state: Dict[int, str] = {}
_last_job_key: Dict[int, str] = {}
_last_write_ts: Dict[int, float] = {}
_last_ams_sync_ts: Dict[int, float] = {}
ACTIVE_WRITE_INTERVAL_S = 60.0
AMS_SYNC_INTERVAL_S = 300.0


def _norm_job_title(raw: Optional[str]) -> str:
    s = (raw or "").strip().lower()
    for ext in (".gcode.3mf", ".3mf", ".gcode"):
        if s.endswith(ext):
            s = s[: -len(ext)]
    return " ".join(s.replace("_", " ").split())


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _parse_iso(val: Any) -> Optional[datetime]:
    if not val or not isinstance(val, str):
        return None
    s = val.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(s)
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _load_json(raw: Optional[str]) -> Dict[str, Any]:
    try:
        data = json.loads(raw or "{}")
        return data if isinstance(data, dict) else {}
    except ValueError:
        return {}


def _active_material_from_mqtt(p: Dict[str, Any]) -> Optional[str]:
    """Best-effort active filament type from MQTT print payload."""
    ams = p.get("ams") or {}
    tray_now = str(ams.get("tray_now") if ams.get("tray_now") is not None else "")
    for unit in ams.get("ams") or []:
        uid = str(unit.get("id", ""))
        for tray in unit.get("tray") or []:
            tid = str(tray.get("id", ""))
            # Bambu encodes tray_now as unit*4 + slot (or "254" for external spool)
            try:
                encoded = str(int(uid) * 4 + int(tid))
            except (TypeError, ValueError):
                encoded = ""
            if tray_now and tray_now == encoded and tray.get("tray_type"):
                return str(tray.get("tray_sub_brands") or tray.get("tray_type"))
    # External spool
    vt = p.get("vt_tray") or {}
    if tray_now == "254" and vt.get("tray_type"):
        return str(vt.get("tray_sub_brands") or vt.get("tray_type"))
    # Fallback: first non-empty tray type
    for unit in ams.get("ams") or []:
        for tray in unit.get("tray") or []:
            if tray.get("tray_type"):
                return str(tray.get("tray_sub_brands") or tray.get("tray_type"))
    return None


def _material_from_cloud_task(task: Dict[str, Any]) -> Optional[str]:
    materials: List[str] = []
    for item in task.get("amsDetailMapping") or []:
        if not isinstance(item, dict):
            continue
        t = item.get("filamentType") or item.get("material")
        if t and str(t) not in materials:
            materials.append(str(t))
    if materials:
        return ", ".join(materials)
    if task.get("filamentType"):
        return str(task["filamentType"])
    return None


def _settings_from_mqtt(p: Dict[str, Any]) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    mapping = {
        "nozzle_temper": "nozzle_temp",
        "nozzle_target_temper": "nozzle_target",
        "bed_temper": "bed_temp",
        "bed_target_temper": "bed_target",
        "chamber_temper": "chamber_temp",
        "nozzle_diameter": "nozzle",
        "spd_lvl": "speed_level",
        "spd_mag": "speed_pct",
        "mc_percent": "progress_pct",
        "layer_num": "layer",
        "total_layer_num": "total_layers",
        "mc_remaining_time": "remaining_min",
        "gcode_file": "gcode_file",
    }
    for src, dst in mapping.items():
        if p.get(src) is not None:
            out[dst] = p[src]
    ipcam = p.get("ipcam") or {}
    if isinstance(ipcam, dict) and ipcam.get("timelapse") is not None:
        out["timelapse"] = ipcam["timelapse"]
    if p.get("timelapse") is not None:
        out["timelapse"] = p["timelapse"]
    return out


def _settings_from_cloud_task(task: Dict[str, Any]) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    for src, dst in (
        ("deviceModel", "device_model"),
        ("deviceName", "device_name"),
        ("bedType", "bed_type"),
        ("plateIndex", "plate_index"),
        ("nozzleDiameter", "nozzle"),
        ("length", "filament_mm"),
        ("costTime", "estimated_sec"),
        ("mode", "mode"),
    ):
        if task.get(src) is not None and task.get(src) != "":
            out[dst] = task[src]
    if task.get("timelapse") is not None:
        out["timelapse"] = task["timelapse"]
    return out


def _extract_hms_summary(p: Dict[str, Any]) -> Optional[str]:
    hms = p.get("hms") or []
    err = p.get("print_error")
    parts: List[str] = []
    if err:
        parts.append(f"print_error={err}")
    for h in hms[:10]:
        if isinstance(h, dict):
            parts.append(f"HMS {h.get('attr', '?')}:{h.get('code', '?')}")
    return "; ".join(parts) if parts else None


def _job_id_from_mqtt(serial: str, p: Dict[str, Any]) -> str:
    sid = str(p.get("subtask_id") or "").strip()
    if sid and sid != "0":
        return f"subtask:{sid}"
    name = str(p.get("subtask_name") or p.get("gcode_file") or "print").strip()
    return f"mqtt:{serial}:{name}"


def _find_matching_log(
    session: Session,
    printer_id: int,
    ext_id: str,
    title: Optional[str] = None,
    started_at: Optional[datetime] = None,
    prefer_active: bool = False,
    alt_ext_ids: Optional[List[str]] = None,
) -> Optional[PrintLog]:
    for candidate_id in [ext_id, *(alt_ext_ids or [])]:
        if not candidate_id:
            continue
        existing = session.exec(
            select(PrintLog).where(PrintLog.external_job_id == candidate_id)
        ).first()
        if existing:
            return existing

    norm_want = _norm_job_title(title)
    if prefer_active:
        active_rows = session.exec(
            select(PrintLog)
            .where(PrintLog.printer_id == printer_id, PrintLog.outcome == "in_progress")
            .order_by(PrintLog.id.desc())
        ).all()
        for active in active_rows:
            norm_act = _norm_job_title(active.title)
            if not norm_want or norm_act in ("live print", "untitled print", "") or norm_act == norm_want:
                return active

    if norm_want:
        candidates = session.exec(
            select(PrintLog)
            .where(PrintLog.printer_id == printer_id)
            .order_by(PrintLog.id.desc())
        ).all()
        for c in candidates:
            if _norm_job_title(c.title) != norm_want:
                continue
            if c.outcome == "in_progress":
                return c
            is_unlinked_mqtt = c.source == "bambu_mqtt" and not (c.external_job_id or "").startswith("cloud:")
            window_s = 86400 if is_unlinked_mqtt else 7200
            if started_at:
                ref = c.started_at or c.created_at
                if ref:
                    if ref.tzinfo is None:
                        ref = ref.replace(tzinfo=timezone.utc)
                    cmp_dt = started_at.replace(tzinfo=timezone.utc) if started_at.tzinfo is None else started_at
                    if abs((ref - cmp_dt).total_seconds()) < window_s:
                        return c
    return None


def dedupe_active_logs(session: Session, printer_id: Optional[int] = None) -> int:
    """Keep one active PrintLog per printer (newest job); close older orphaned ones cleanly."""
    q = select(PrintLog).where(PrintLog.outcome == "in_progress")
    if printer_id is not None:
        q = q.where(PrintLog.printer_id == printer_id)
    rows = session.exec(q.order_by(PrintLog.id.desc())).all()
    by_printer: Dict[Optional[int], List[PrintLog]] = {}
    for r in rows:
        if r.printer_id is None:
            continue
        by_printer.setdefault(r.printer_id, []).append(r)

    removed = 0
    now_dt = _utcnow()
    for pid, group in by_printer.items():
        if len(group) <= 1:
            continue
        # Keep the most recently active/newest job (prefer cloud only if same job)
        group.sort(
            key=lambda x: (
                (x.started_at or x.created_at).timestamp() if (x.started_at or x.created_at) else 0.0,
                x.source == "bambu_cloud",
                x.id or 0,
            ),
            reverse=True,
        )
        keeper = group[0]
        keeper_norm = _norm_job_title(keeper.title)
        keeper_settings = _load_json(keeper.settings_json)
        keeper_raw = _load_json(keeper.raw_cloud_json)
        for dup in group[1:]:
            dup_norm = _norm_job_title(dup.title)
            if dup_norm and keeper_norm and dup_norm != keeper_norm and dup_norm not in ("live print", "untitled print"):
                # Different older print was stuck in_progress -> close it instead of merging into new job
                dup.outcome = "partial"
                dup.ended_at = dup.ended_at or dup.updated_at or now_dt
                dup.updated_at = now_dt
                session.add(dup)
                continue
            dup_settings = _load_json(dup.settings_json)
            for k, v in dup_settings.items():
                keeper_settings.setdefault(k, v)
            dup_raw = _load_json(dup.raw_cloud_json)
            for k, v in dup_raw.items():
                keeper_raw.setdefault(k, v)
            if not keeper.cover_url and dup.cover_url:
                keeper.cover_url = dup.cover_url
            if not keeper.material and dup.material:
                keeper.material = dup.material
            if not keeper.started_at and dup.started_at:
                keeper.started_at = dup.started_at
            if keeper.title in ("Live print", "Untitled print") and dup.title:
                keeper.title = dup.title
            session.delete(dup)
            removed += 1
        keeper.settings_json = json.dumps(keeper_settings, default=str)
        keeper.raw_cloud_json = json.dumps(keeper_raw, default=str)
        session.add(keeper)
    if removed or any(len(g) > 1 for g in by_printer.values()):
        session.commit()
    return removed


def dedupe_cloud_logs(session: Session, printer_id: Optional[int] = None) -> int:
    """Merge duplicate Bambu Cloud PrintLog rows (same cloud job ID or identical job signature)."""
    q = select(PrintLog).where(PrintLog.source != "manual")
    if printer_id is not None:
        q = q.where(PrintLog.printer_id == printer_id)
    rows = session.exec(q.order_by(PrintLog.id.asc())).all()
    if len(rows) <= 1:
        return 0

    groups: Dict[Tuple[Any, ...], List[PrintLog]] = {}
    for r in rows:
        ext = (r.external_job_id or "").strip()
        if ext.startswith("cloud:"):
            key: Tuple[Any, ...] = ("cloud", bool(r.is_demo), r.printer_id, ext)
        elif r.source == "bambu_cloud":
            # Fallback signature when same cloud job was saved under id vs subtaskId
            sig_time = r.started_at.isoformat()[:16] if r.started_at else (r.printed_on or "")
            key = (
                "sig",
                bool(r.is_demo),
                r.printer_id,
                _norm_job_title(r.title),
                sig_time,
                r.outcome,
                r.duration_min,
                r.filament_g,
            )
        else:
            continue
        groups.setdefault(key, []).append(r)

    removed = 0
    for group in groups.values():
        if len(group) <= 1:
            continue
        # Keep the richest row (linked plan/task, notes/rating, cover, or newest ID)
        group.sort(
            key=lambda x: (
                bool(x.plan_item_id),
                bool(x.task_id),
                bool(x.rating or x.lessons or x.issues),
                bool(x.cover_url),
                bool(x.raw_cloud_json and x.raw_cloud_json != "{}"),
                x.id or 0,
            ),
            reverse=True,
        )
        keeper = group[0]
        keeper_raw = _load_json(keeper.raw_cloud_json)
        keeper_settings = _load_json(keeper.settings_json)
        for dup in group[1:]:
            if not keeper.plan_item_id and dup.plan_item_id:
                keeper.plan_item_id = dup.plan_item_id
            if not keeper.task_id and dup.task_id:
                keeper.task_id = dup.task_id
            if not keeper.file_id and dup.file_id:
                keeper.file_id = dup.file_id
            if not keeper.rating and dup.rating:
                keeper.rating = dup.rating
            if not keeper.issues and dup.issues:
                keeper.issues = dup.issues
            if not keeper.lessons and dup.lessons:
                keeper.lessons = dup.lessons
            if not keeper.tags and dup.tags:
                keeper.tags = dup.tags
            if not keeper.cover_url and dup.cover_url:
                keeper.cover_url = dup.cover_url
            for k, v in _load_json(dup.settings_json).items():
                keeper_settings.setdefault(k, v)
            for k, v in _load_json(dup.raw_cloud_json).items():
                keeper_raw.setdefault(k, v)
            session.delete(dup)
            removed += 1
        keeper.settings_json = json.dumps(keeper_settings, default=str)
        keeper.raw_cloud_json = json.dumps(keeper_raw, default=str)
        session.add(keeper)
    if removed:
        session.commit()
    return removed


def _sync_ams_trays_from_mqtt(session: Session, printer_id: int, p: Dict[str, Any]) -> None:
    """Auto-upsert FilamentSpool entries from live MQTT AMS tray telemetry."""
    units = (p.get("ams") or {}).get("ams") or []
    changed = False
    now_dt = _utcnow()
    for unit_obj in units:
        if not isinstance(unit_obj, dict):
            continue
        try:
            unit = int(unit_obj.get("id", 0))
        except (TypeError, ValueError):
            continue
        for tray in unit_obj.get("tray") or []:
            if not isinstance(tray, dict) or not tray.get("tray_type"):
                continue
            try:
                slot = int(tray.get("id", 0))
            except (TypeError, ValueError):
                continue
            mat = str(tray.get("tray_type") or "PLA").strip()
            brand_name = str(tray.get("tray_sub_brands") or mat).strip()
            raw_color = str(tray.get("tray_color") or "").strip()
            color_hex = f"#{raw_color[:6]}" if len(raw_color) >= 6 else "#94a3b8"
            remain_pct = tray.get("remain")
            existing = session.exec(
                select(FilamentSpool).where(
                    FilamentSpool.printer_id == printer_id,
                    FilamentSpool.ams_unit == unit,
                    FilamentSpool.ams_slot == slot,
                    FilamentSpool.is_archived == False,  # noqa: E712
                    FilamentSpool.is_demo == False,  # noqa: E712
                )
            ).first()
            if existing:
                existing.material = mat
                existing.color_hex = color_hex
                if isinstance(remain_pct, (int, float)) and 0 <= remain_pct <= 100:
                    existing.remaining_g = round((existing.initial_g or 1000.0) * (remain_pct / 100.0), 1)
                existing.updated_at = now_dt
                session.add(existing)
                changed = True
            else:
                init_g = 1000.0
                rem_g = (
                    round(init_g * (remain_pct / 100.0), 1)
                    if isinstance(remain_pct, (int, float)) and 0 <= remain_pct <= 100
                    else init_g
                )
                row = FilamentSpool(
                    name=f"{brand_name} (AMS {unit + 1} · Slot {slot + 1})",
                    brand="Bambu Lab" if "bambu" in brand_name.lower() else "",
                    material=mat,
                    color_hex=color_hex,
                    initial_g=init_g,
                    remaining_g=rem_g,
                    printer_id=printer_id,
                    ams_unit=unit,
                    ams_slot=slot,
                    created_at=now_dt,
                    updated_at=now_dt,
                )
                session.add(row)
                changed = True
    if changed:
        session.commit()


def _deduct_filament_from_log(
    session: Session,
    row: PrintLog,
    task: Optional[Dict[str, Any]] = None,
) -> bool:
    """Idempotently deduct completed print weight from the matching AMS FilamentSpool."""
    if not row.filament_g or row.filament_g <= 0 or not row.printer_id:
        return False
    if row.outcome not in ("success", "failed", "partial"):
        return False
    raw_blob = _load_json(row.raw_cloud_json)
    if raw_blob.get("filament_deducted"):
        return False
    now_dt = _utcnow()
    ref_dt = row.ended_at or row.started_at
    if ref_dt:
        if ref_dt.tzinfo is None:
            ref_dt = ref_dt.replace(tzinfo=timezone.utc)
        # Never retroactively deduct prints older than 48h from current spools
        if (now_dt - ref_dt).total_seconds() > 48 * 3600:
            return False

    spools = session.exec(
        select(FilamentSpool).where(
            FilamentSpool.printer_id == row.printer_id,
            FilamentSpool.is_archived == False,  # noqa: E712
            FilamentSpool.is_demo == False,  # noqa: E712
        )
    ).all()
    if not spools:
        return False

    # Filter out spools created after the print finished
    eligible = []
    for sp in spools:
        sp_created = sp.created_at
        if sp_created and sp_created.tzinfo is None:
            sp_created = sp_created.replace(tzinfo=timezone.utc)
        if not ref_dt or not sp_created or sp_created <= ref_dt:
            eligible.append(sp)
    if not eligible:
        return False

    target: Optional[FilamentSpool] = None
    # 1) Try matching AMS slot from cloud amsDetailMapping
    if isinstance(task, dict):
        for item in task.get("amsDetailMapping") or []:
            if not isinstance(item, dict):
                continue
            ams_id = item.get("ams")
            slot_id = item.get("slot")
            if ams_id is None:
                ams_id = item.get("amsId")
            if slot_id is None:
                slot_id = item.get("slotId")
            if ams_id is not None and slot_id is not None:
                for sp in eligible:
                    if sp.ams_unit == int(ams_id) and sp.ams_slot == int(slot_id):
                        target = sp
                        break
            if target:
                break

    # 2) Fallback: match material among spools loaded in AMS
    if target is None and row.material:
        mat_upper = row.material.upper()
        ams_loaded = [sp for sp in eligible if sp.ams_unit is not None and sp.ams_slot is not None]
        for sp in ams_loaded + eligible:
            if sp.material and sp.material.upper() in mat_upper:
                target = sp
                break

    if target is None:
        return False

    target.remaining_g = max(0.0, round((target.remaining_g or 0.0) - float(row.filament_g), 1))
    target.updated_at = now_dt
    session.add(target)
    raw_blob["filament_deducted"] = True
    raw_blob["filament_deducted_spool_id"] = target.id
    raw_blob["filament_deducted_g"] = float(row.filament_g)
    row.raw_cloud_json = json.dumps(raw_blob, default=str)
    session.add(row)
    return True


def record_mqtt_snapshot(printer_id: int, serial: str, raw: Dict[str, Any]) -> None:
    """Persist live MQTT print lifecycle transitions and telemetry to PrintLog."""
    p = raw.get("print") if isinstance(raw, dict) else None
    if not isinstance(p, dict):
        return
    try:
        from app.core.push_service import notify_printer_telemetry
        printer_name = f"Printer #{printer_id}"
        try:
            with Session(engine) as _s:
                pr = _s.get(Printer, printer_id)
                if pr and pr.name:
                    printer_name = pr.name
        except Exception:
            pass
        notify_printer_telemetry(printer_id, printer_name, p)
    except Exception:
        log.debug("printer %s: push telemetry hook error", printer_id)

    state = str(p.get("gcode_state") or "").upper()
    now_ts = time.time()

    # Periodically auto-sync AMS trays to FilamentSpool even when idle
    has_ams = bool((p.get("ams") or {}).get("ams"))
    should_sync_ams = False
    if has_ams:
        with _last_write_lock:
            last_ams = _last_ams_sync_ts.get(printer_id, 0.0)
            if now_ts - last_ams >= AMS_SYNC_INTERVAL_S or state in _DONE_STATES:
                _last_ams_sync_ts[printer_id] = now_ts
                should_sync_ams = True
    if should_sync_ams:
        try:
            with Session(engine) as session:
                _sync_ams_trays_from_mqtt(session, printer_id, p)
        except Exception:
            log.exception("printer %s: failed to auto-sync AMS spools", printer_id)

    if not state:
        return

    ext_id = _job_id_from_mqtt(serial, p)
    title = str(p.get("subtask_name") or p.get("gcode_file") or "Live print").strip()
    if title.endswith(".gcode.3mf"):
        title = title[: -len(".gcode.3mf")]
    elif title.endswith(".3mf"):
        title = title[: -len(".3mf")]
    job_key = f"{ext_id}|{title}"

    with _last_write_lock:
        prev_state = _last_state.get(printer_id)
        prev_job = _last_job_key.get(printer_id)
        last_ts = _last_write_ts.get(printer_id, 0.0)
        transitioned = state != prev_state
        job_changed = job_key != prev_job
        should_write = (
            (state in _ACTIVE_STATES and (transitioned or job_changed or now_ts - last_ts >= ACTIVE_WRITE_INTERVAL_S))
            or (state in _DONE_STATES and (transitioned or job_changed or prev_state is None))
        )
        _last_state[printer_id] = state
        _last_job_key[printer_id] = job_key
        if not should_write:
            return
        _last_write_ts[printer_id] = now_ts

    now_dt = _utcnow()
    mqtt_settings = _settings_from_mqtt(p)
    material = _active_material_from_mqtt(p)
    hms_summary = _extract_hms_summary(p)

    try:
        with Session(engine) as session:
            row = _find_matching_log(
                session,
                printer_id=printer_id,
                ext_id=ext_id,
                title=title,
                started_at=now_dt,
                prefer_active=True,
            )
            if state in _ACTIVE_STATES:
                # Close any other stale in_progress rows from previous prints before creating/updating this job
                closed_stale = False
                other_active = session.exec(
                    select(PrintLog).where(
                        PrintLog.printer_id == printer_id,
                        PrintLog.outcome == "in_progress",
                    )
                ).all()
                for stale in other_active:
                    if row is not None and stale.id == row.id:
                        continue
                    stale.outcome = "partial"
                    stale.ended_at = stale.ended_at or stale.updated_at or now_dt
                    stale.updated_at = now_dt
                    session.add(stale)
                    closed_stale = True
                if closed_stale and not os.environ.get("PYTEST_CURRENT_TEST"):
                    threading.Thread(target=sync_printer_history_bg, args=(printer_id,), daemon=True).start()
                if row is None:
                    raw_blob = {
                        "mqtt_start": p,
                        "mqtt_latest": p,
                        "serial": serial,
                        "recorded_at": now_dt.isoformat(),
                    }
                    row = PrintLog(
                        title=title or "Live print",
                        printed_on=now_dt.date().isoformat(),
                        printer_id=printer_id,
                        outcome="in_progress",
                        material=material,
                        settings_json=json.dumps(mqtt_settings, default=str),
                        source="bambu_mqtt",
                        external_job_id=ext_id,
                        started_at=now_dt,
                        raw_cloud_json=json.dumps(raw_blob, default=str),
                    )
                    if hms_summary:
                        row.issues = hms_summary
                    session.add(row)
                else:
                    if title and row.title in ("Live print", "Untitled print"):
                        row.title = title
                    if not row.material and material:
                        row.material = material
                    if not row.started_at:
                        row.started_at = now_dt
                    row.outcome = "in_progress"
                    cur_settings = _load_json(row.settings_json)
                    cur_settings.update(mqtt_settings)
                    row.settings_json = json.dumps(cur_settings, default=str)
                    raw_blob = _load_json(row.raw_cloud_json)
                    raw_blob.setdefault("mqtt_start", p)
                    raw_blob["mqtt_latest"] = p
                    raw_blob["updated_at"] = now_dt.isoformat()
                    row.raw_cloud_json = json.dumps(raw_blob, default=str)
                    if hms_summary and not row.issues:
                        row.issues = hms_summary
                    if row.started_at:
                        row.duration_min = max(0, int((now_dt - row.started_at).total_seconds() // 60))
                    row.updated_at = now_dt
                    session.add(row)
                session.commit()
            elif state in _DONE_STATES and row is not None:
                row.outcome = _DONE_STATES[state]
                row.ended_at = now_dt
                if row.started_at:
                    row.duration_min = max(1, int((now_dt - row.started_at).total_seconds() // 60))
                cur_settings = _load_json(row.settings_json)
                cur_settings.update(mqtt_settings)
                row.settings_json = json.dumps(cur_settings, default=str)
                raw_blob = _load_json(row.raw_cloud_json)
                raw_blob["mqtt_final"] = p
                raw_blob["finished_at"] = now_dt.isoformat()
                row.raw_cloud_json = json.dumps(raw_blob, default=str)
                if hms_summary:
                    row.issues = f"{row.issues}\n{hms_summary}".strip() if row.issues else hms_summary
                row.updated_at = now_dt
                session.add(row)
                session.commit()
                # Kick off a cloud history sync to pull cover image, exact weight, costTime, etc.
                threading.Thread(target=sync_printer_history_bg, args=(printer_id,), daemon=True).start()
    except Exception:
        log.exception("printer %s: failed to record MQTT print log", printer_id)


def _outcome_from_cloud_task(task: Dict[str, Any], start_dt: Optional[datetime], end_dt: Optional[datetime]) -> str:
    raw_st = task.get("status")
    try:
        st = int(raw_st) if raw_st is not None and str(raw_st).strip() != "" else None
    except (TypeError, ValueError):
        st = None
    st_text = str(raw_st or "").strip().lower()
    if st == 2 or st_text in ("finish", "finished", "success"):
        return "success"
    if st == 3 or st_text in ("fail", "failed", "cancel", "canceled"):
        return "failed"
    if st == 4:
        has_err = bool(task.get("failedType") or task.get("printError") or task.get("errorCode"))
        return "failed" if has_err else "partial"
    if start_dt and not end_dt:
        return "in_progress"
    if start_dt and end_dt and (end_dt - start_dt).total_seconds() < 60:
        cost_sec = float(task.get("costTime") or 0)
        return "partial" if cost_sec >= 120 else "in_progress"
    return "in_progress" if st == 1 else "partial"


def _backfill_key(printer_id: int) -> str:
    return f"bambu_backfill_printer_{printer_id}"


def is_backfill_complete(session: Session, printer_id: Optional[int]) -> bool:
    if not printer_id:
        return False
    return session.get(AppSetting, _backfill_key(printer_id)) is not None


def _get_printer_sync_lock(printer_id: Optional[int]) -> threading.Lock:
    pid = printer_id or 0
    with _sync_locks_guard:
        lk = _printer_sync_locks.get(pid)
        if lk is None:
            lk = threading.Lock()
            _printer_sync_locks[pid] = lk
        return lk


def sync_printer_history(
    session: Session,
    printer: Printer,
    limit: int = 50,
    full: bool = False,
    max_pages_override: Optional[int] = None,
) -> Dict[str, Any]:
    """Fetch and upsert Bambu Cloud task history for one printer."""
    with _get_printer_sync_lock(printer.id):
        return _sync_printer_history_unlocked(
            session,
            printer,
            limit=limit,
            full=full,
            max_pages_override=max_pages_override,
        )


def _sync_printer_history_unlocked(
    session: Session,
    printer: Printer,
    limit: int = 50,
    full: bool = False,
    max_pages_override: Optional[int] = None,
) -> Dict[str, Any]:
    """Fetch and upsert Bambu Cloud task history for one printer (lock held by caller)."""
    token = (printer.cloud_token or "").strip()
    if not token:
        return {"printer_id": printer.id, "created": 0, "updated": 0, "skipped": 0, "total": 0, "error": "No Bambu Cloud token saved"}

    need_full = bool(full or not is_backfill_complete(session, printer.id))
    page_size = max(1, min(limit, 100))
    in_pytest = bool(os.environ.get("PYTEST_CURRENT_TEST"))
    # Bound synchronous HTTP pages so Render/reverse-proxy requests never hit 30s timeout
    max_pages = max_pages_override if max_pages_override is not None else ((40 if in_pytest else 3) if need_full else 10)

    tasks: List[Dict[str, Any]] = []
    seen_task_ids: set[str] = set()
    page = 0
    has_more_pages = False
    while page < max_pages:
        batch = bambu_cloud.fetch_tasks(
            token=token,
            region=printer.cloud_region or "global",
            device_id=printer.serial,
            limit=page_size,
            offset=page * page_size,
        )
        if not batch:
            break
        new_in_batch = False
        batch_hits_known_terminal = False
        for t in batch:
            tid = str(t.get("id") or t.get("subtaskId") or "").strip()
            if tid and tid in seen_task_ids:
                continue
            if tid:
                seen_task_ids.add(tid)
            tasks.append(t)
            new_in_batch = True
            if not need_full and tid:
                existing = session.exec(select(PrintLog).where(PrintLog.external_job_id == f"cloud:{tid}")).first()
                if existing and existing.outcome in ("success", "failed", "partial") and bool(existing.raw_cloud_json):
                    batch_hits_known_terminal = True
        if not new_in_batch or len(batch) < page_size:
            break
        if not need_full and batch_hits_known_terminal:
            break
        page += 1
        if page >= max_pages and len(batch) == page_size:
            has_more_pages = True

    created = 0
    updated = 0
    skipped = 0
    pending_photos: List[Tuple[PrintLog, Optional[str], Optional[str]]] = []
    for task in tasks:
        raw_id = str(task.get("id") or task.get("subtaskId") or "").strip()
        if not raw_id:
            continue
        ext_id = f"cloud:{raw_id}"
        title = str(task.get("title") or task.get("designTitle") or task.get("subtaskName") or "Untitled print").strip()
        start_dt = _parse_iso(task.get("startTime"))
        end_dt = _parse_iso(task.get("endTime"))
        outcome = _outcome_from_cloud_task(task, start_dt, end_dt)

        wall_min: Optional[int] = None
        if start_dt and end_dt and (end_dt - start_dt).total_seconds() >= 60:
            wall_min = max(1, round((end_dt - start_dt).total_seconds() / 60))
        cost_min: Optional[int] = None
        if task.get("costTime"):
            try:
                ct_sec = float(task["costTime"])
                if ct_sec >= 60:
                    cost_min = max(1, round(ct_sec / 60))
            except (TypeError, ValueError):
                cost_min = None
        # Prefer Bambu costTime when wall-clock start/end diff is artificially tiny (<5m vs >=10m job)
        if cost_min is not None and (wall_min is None or (wall_min < 5 and cost_min >= 10)):
            duration_min = cost_min
        else:
            duration_min = wall_min if wall_min is not None else cost_min

        filament_g: Optional[float] = None
        if task.get("weight") is not None:
            try:
                filament_g = round(float(task["weight"]), 1)
            except (TypeError, ValueError):
                filament_g = None

        material = _material_from_cloud_task(task)
        cover_url = str(task.get("cover") or "").strip() or None
        snap_url = str(task.get("snapShot") or task.get("snapshot") or "").strip() or None
        cloud_settings = _settings_from_cloud_task(task)
        printed_on = (start_dt or end_dt or _utcnow()).date().isoformat()

        subtask_id = str(task.get("subtaskId") or "").strip()
        alt_ids = [f"subtask:{subtask_id}"] if subtask_id and subtask_id != "0" else []
        row = _find_matching_log(
            session,
            printer_id=printer.id,
            ext_id=ext_id,
            title=title,
            started_at=start_dt,
            prefer_active=(outcome == "in_progress"),
            alt_ext_ids=alt_ids,
        )
        if row is None:
            row = PrintLog(
                title=title,
                printed_on=printed_on,
                printer_id=printer.id,
                outcome=outcome,
                material=material,
                duration_min=duration_min,
                filament_g=filament_g,
                settings_json=json.dumps(cloud_settings, default=str),
                source="bambu_cloud",
                external_job_id=ext_id,
                cover_url=cover_url,
                started_at=start_dt,
                ended_at=end_dt,
                raw_cloud_json=json.dumps({"cloud_task": task}, default=str),
            )
            session.add(row)
            created += 1
        else:
            meaningful_change = (
                row.outcome != outcome
                or row.title != (title or row.title)
                or (duration_min is not None and row.duration_min != duration_min)
                or (filament_g is not None and row.filament_g != filament_g)
                or (material and row.material != material)
                or (end_dt and row.ended_at != end_dt)
                or not row.raw_cloud_json
                or row.source == "manual"
            )
            if not meaningful_change and not full and row.outcome in ("success", "failed", "partial"):
                # Still refresh expired S3 URLs quietly without bumping updated_at or forcing client delta refetch
                if cover_url:
                    row.cover_url = cover_url
                raw_blob = _load_json(row.raw_cloud_json)
                raw_blob["cloud_task"] = task
                row.raw_cloud_json = json.dumps(raw_blob, default=str)
                session.add(row)
                updated += 1
                skipped += 1
            else:
                row.title = title or row.title
                row.printed_on = printed_on or row.printed_on
                row.printer_id = printer.id
                row.outcome = outcome
                row.external_job_id = ext_id
                if row.source == "manual":
                    row.source = "bambu_cloud"
                if material:
                    row.material = material
                if duration_min is not None:
                    row.duration_min = duration_min
                if filament_g is not None:
                    row.filament_g = filament_g
                if cover_url:
                    row.cover_url = cover_url
                if start_dt:
                    row.started_at = start_dt
                if end_dt:
                    row.ended_at = end_dt
                cur_settings = _load_json(row.settings_json)
                cur_settings.update(cloud_settings)
                row.settings_json = json.dumps(cur_settings, default=str)
                raw_blob = _load_json(row.raw_cloud_json)
                raw_blob["cloud_task"] = task
                row.raw_cloud_json = json.dumps(raw_blob, default=str)
                row.updated_at = _utcnow()
                session.add(row)
                updated += 1
        _deduct_filament_from_log(session, row, task=task)
        if cover_url or snap_url:
            pending_photos.append((row, cover_url, snap_url))

    if need_full and printer.id and not has_more_pages:
        bf_row = session.get(AppSetting, _backfill_key(printer.id)) or AppSetting(key=_backfill_key(printer.id))
        bf_row.value = json.dumps({"completed_at": _utcnow().isoformat(), "count": len(tasks)})
        session.add(bf_row)

    session.commit()
    dedupe_active_logs(session, printer.id)
    dedupe_cloud_logs(session, printer.id)
    if pending_photos and not in_pytest:
        cache_logs_photos_bg([(r.id, cu, su) for r, cu, su in pending_photos if r.id])
    if need_full and has_more_pages and printer.id and not in_pytest:
        threading.Thread(target=sync_printer_history_bg, args=(printer.id, True), daemon=True).start()
    return {
        "printer_id": printer.id,
        "created": created,
        "updated": updated,
        "skipped": skipped,
        "total": len(tasks),
        "full": need_full,
    }


def sync_printer_history_bg(printer_id: int, deep_backfill: bool = False) -> None:
    try:
        with Session(engine) as session:
            printer = session.get(Printer, printer_id)
            if printer and printer.cloud_token:
                res = sync_printer_history(
                    session,
                    printer,
                    full=deep_backfill,
                    max_pages_override=40 if deep_backfill else None,
                )
                log.info("printer %s: cloud history sync %s", printer_id, res)
    except Exception as e:
        log.warning("printer %s: cloud history sync failed: %s", printer_id, e)
