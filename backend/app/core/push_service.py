"""Web Push (VAPID) delivery, printer lifecycle + per-layer alerts, and task alerts."""
import base64
import json
import logging
import threading
from typing import Any, Dict, Iterable, List, Optional, Tuple

from cryptography.hazmat.primitives import serialization
from py_vapid import Vapid02
from pywebpush import WebPushException, webpush
from sqlmodel import Session, select

from app.database import engine
from app.models import AppSetting, PushSubscription, utcnow

log = logging.getLogger("wandos.push")

_VAPID_PUB_KEY = "vapid_public_key"
_VAPID_PRIV_KEY = "vapid_private_pem"
_vapid_lock = threading.Lock()
_cached_vapid: Optional[Tuple[str, str]] = None  # (url_safe_pub_b64, private_pem)

# Per-printer state tracking for MQTT transition + per-layer testing notifications
_printer_track_lock = threading.Lock()
_printer_last_state: Dict[int, str] = {}
_printer_last_layer: Dict[int, int] = {}
_printer_last_job: Dict[int, str] = {}
_test_layer_counter = 0

_ACTIVE_STATES = {"PREPARE", "RUNNING", "PAUSE", "SLICING"}
_PRINTING_STATES = {"PREPARE", "RUNNING"}


def get_or_create_vapid_keys(session: Session) -> Tuple[str, str]:
    """Return (public_key_b64url, private_pem), generating and persisting P-256 keys once."""
    global _cached_vapid
    with _vapid_lock:
        if _cached_vapid is not None:
            return _cached_vapid
        pub_row = session.get(AppSetting, _VAPID_PUB_KEY)
        priv_row = session.get(AppSetting, _VAPID_PRIV_KEY)
        if pub_row and priv_row and pub_row.value and priv_row.value:
            _cached_vapid = (pub_row.value, priv_row.value)
            return _cached_vapid

        vapid = Vapid02()
        vapid.generate_keys()
        private_pem = vapid.private_pem().decode("utf-8")
        raw_pub = vapid.public_key.public_bytes(
            serialization.Encoding.X962,
            serialization.PublicFormat.UncompressedPoint,
        )
        public_b64 = base64.urlsafe_b64encode(raw_pub).rstrip(b"=").decode("ascii")

        if pub_row:
            pub_row.value = public_b64
        else:
            pub_row = AppSetting(key=_VAPID_PUB_KEY, value=public_b64)
        if priv_row:
            priv_row.value = private_pem
        else:
            priv_row = AppSetting(key=_VAPID_PRIV_KEY, value=private_pem)
        session.add(pub_row)
        session.add(priv_row)
        session.commit()
        _cached_vapid = (public_b64, private_pem)
        return _cached_vapid


def _deliver_batch(sub_dicts: List[Dict[str, Any]], payload: Dict[str, Any], private_pem: str) -> Tuple[int, int]:
    """Send Web Push synchronously to a list of subscriptions and clean up gone endpoints."""
    sent = 0
    failed = 0
    gone_ids: List[int] = []
    data_str = json.dumps(payload)

    for sub in sub_dicts:
        sub_info = {
            "endpoint": sub["endpoint"],
            "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]},
        }
        try:
            vapid = Vapid02.from_pem(private_pem.encode("utf-8"))
            webpush(
                subscription_info=sub_info,
                data=data_str,
                vapid_private_key=vapid,
                vapid_claims={"sub": "mailto:notifications@wandos.app"},
                ttl=120,
            )
            sent += 1
        except WebPushException as exc:
            status_code = exc.response.status_code if exc.response is not None else None
            if status_code in (404, 410) and sub.get("id"):
                gone_ids.append(sub["id"])
            failed += 1
            log.warning("push delivery failed (%s) endpoint=%s: %s", status_code, sub["endpoint"][:60], exc)
        except Exception as exc:
            failed += 1
            log.debug("push delivery error: %s", exc)

    if gone_ids:
        try:
            with Session(engine) as session:
                for sid in gone_ids:
                    row = session.get(PushSubscription, sid)
                    if row:
                        session.delete(row)
                session.commit()
        except Exception:
            pass
    return sent, failed


def _serialize_subs(subs: Iterable[PushSubscription]) -> List[Dict[str, Any]]:
    return [
        {"id": s.id, "endpoint": s.endpoint, "p256dh": s.p256dh, "auth": s.auth}
        for s in subs
    ]


def dispatch_push_sync(
    session: Session,
    payload: Dict[str, Any],
    *,
    user_id: Optional[int] = None,
    require_print_events: bool = False,
    require_every_layer: bool = False,
    require_tasks: bool = False,
) -> Tuple[int, int]:
    """Immediate synchronous delivery (used by /test endpoints and background helpers)."""
    stmt = select(PushSubscription)
    if user_id is not None:
        stmt = stmt.where(PushSubscription.user_id == user_id)
    if require_print_events:
        stmt = stmt.where(PushSubscription.notify_print_events == True)  # noqa: E712
    if require_every_layer:
        stmt = stmt.where(PushSubscription.notify_every_layer == True)  # noqa: E712
    if require_tasks:
        stmt = stmt.where(PushSubscription.notify_tasks == True)  # noqa: E712

    subs = session.exec(stmt).all()
    if not subs:
        return 0, 0
    _, private_pem = get_or_create_vapid_keys(session)
    return _deliver_batch(_serialize_subs(subs), payload, private_pem)


def dispatch_push_async(
    payload: Dict[str, Any],
    *,
    user_id: Optional[int] = None,
    require_print_events: bool = False,
    require_every_layer: bool = False,
    require_tasks: bool = False,
) -> None:
    """Fire-and-forget Web Push in a daemon thread so MQTT/API calls stay instant."""
    def _runner():
        try:
            with Session(engine) as session:
                dispatch_push_sync(
                    session,
                    payload,
                    user_id=user_id,
                    require_print_events=require_print_events,
                    require_every_layer=require_every_layer,
                    require_tasks=require_tasks,
                )
        except Exception:
            log.debug("background push error", exc_info=True)

    threading.Thread(target=_runner, name="push-dispatch", daemon=True).start()


def notify_printer_telemetry(
    printer_id: int,
    printer_name: str,
    p: Dict[str, Any],
) -> None:
    """Inspect live Bambu MQTT print payload and trigger print lifecycle + per-layer push notifications."""
    if not isinstance(p, dict):
        return
    state = str(p.get("gcode_state") or "").upper()
    if not state:
        return

    job_title = str(p.get("subtask_name") or p.get("gcode_file") or printer_name or "Print job").strip()
    for ext in (".gcode.3mf", ".3mf"):
        if job_title.endswith(ext):
            job_title = job_title[: -len(ext)]

    layer = p.get("layer_num")
    total_layers = p.get("total_layer_num")
    pct = p.get("mc_percent")
    nozzle = p.get("nozzle_temper")
    job_key = str(p.get("subtask_id") or p.get("gcode_file") or "")

    lifecycle_payload: Optional[Dict[str, Any]] = None
    layer_payload: Optional[Dict[str, Any]] = None

    with _printer_track_lock:
        prev_state = _printer_last_state.get(printer_id)
        prev_layer = _printer_last_layer.get(printer_id)
        prev_job = _printer_last_job.get(printer_id)

        if job_key and job_key != prev_job:
            prev_layer = None
            _printer_last_job[printer_id] = job_key

        _printer_last_state[printer_id] = state

        # 1) Print Lifecycle Transitions
        if prev_state is not None and state != prev_state:
            if state in _PRINTING_STATES and prev_state not in _ACTIVE_STATES:
                lifecycle_payload = {
                    "title": f"🖨️ Print Started · {printer_name}",
                    "body": f"{job_title}",
                    "tag": f"wandos-print-state-{printer_id}",
                    "url": "/prints?tab=printers",
                    "renotify": True,
                }
            elif state == "PAUSE" and prev_state in _PRINTING_STATES:
                layer_txt = f" · Layer {layer}/{total_layers}" if layer and total_layers else ""
                lifecycle_payload = {
                    "title": f"⏸️ Print Paused · {printer_name}",
                    "body": f"{job_title}{layer_txt}",
                    "tag": f"wandos-print-state-{printer_id}",
                    "url": "/prints?tab=printers",
                    "renotify": True,
                }
            elif state == "FINISH" and prev_state in _ACTIVE_STATES:
                lifecycle_payload = {
                    "title": f"✅ Print Complete · {printer_name}",
                    "body": f"{job_title} finished printing.",
                    "tag": f"wandos-print-state-{printer_id}",
                    "url": "/prints?tab=logs",
                    "renotify": True,
                }
            elif state == "FAILED" and prev_state in _ACTIVE_STATES:
                lifecycle_payload = {
                    "title": f"⚠️ Print Stopped · {printer_name}",
                    "body": f"{job_title} stopped at {pct if pct is not None else '?'}%.",
                    "tag": f"wandos-print-state-{printer_id}",
                    "url": "/prints?tab=printers",
                    "renotify": True,
                }

        # 2) Every Layer Notification (when notify_every_layer is enabled by subscriber)
        if state in _PRINTING_STATES and isinstance(layer, int) and layer > 0:
            if prev_layer is not None and layer != prev_layer:
                layer_str = f"Layer {layer}/{total_layers}" if total_layers else f"Layer {layer}"
                details = [job_title]
                if pct is not None:
                    details.append(f"{pct}%")
                if nozzle is not None:
                    details.append(f"{round(float(nozzle))}°C")
                layer_payload = {
                    "title": f"🧱 {layer_str} · {printer_name}",
                    "body": " · ".join(details),
                    "tag": f"wandos-layer-{printer_id}-{layer}",
                    "url": "/prints?tab=printers",
                    "renotify": True,
                }
            _printer_last_layer[printer_id] = layer
        elif state in ("FINISH", "FAILED", "IDLE"):
            _printer_last_layer.pop(printer_id, None)

    if lifecycle_payload:
        dispatch_push_async(lifecycle_payload, require_print_events=True)
    if layer_payload:
        dispatch_push_async(layer_payload, require_every_layer=True)


def next_test_layer_number() -> int:
    global _test_layer_counter
    with _printer_track_lock:
        _test_layer_counter += 1
        return _test_layer_counter
