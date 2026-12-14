"""Durable local thumbnail cache & on-demand Bambu Cloud URL refresher for PrintLog photos.

Bambu Cloud returns pre-signed S3 URLs (`cover` and `snapShot`) with `X-Amz-Expires=3600`
(1 hour lifetime). This module caches downloaded plate covers and finish camera snapshots
under `DATA_DIR/log_thumbs/` when synced, and transparently refreshes expired S3 URLs from
Bambu Cloud on demand whenever an uncached/older log photo is requested.
"""
import json
import logging
import ssl
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

from sqlmodel import Session

from app.core import bambu_cloud
from app.core.config import settings
from app.hub_models import Printer, PrintLog

log = logging.getLogger("wandos.log_media")

VALID_KINDS = {"cover", "snapshot"}
MAX_IMAGE_BYTES = 8 * 1024 * 1024
PRINTER_TASK_CACHE_TTL_S = 90.0
NEG_CACHE_TTL_S = 60.0

_cache_lock = threading.Lock()
_printer_tasks_cache: Dict[int, Tuple[float, List[Dict[str, Any]]]] = {}
_neg_cache: Dict[Tuple[int, str], float] = {}


def _thumbs_dir() -> Path:
    d = settings.data_path / "log_thumbs"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _thumb_path(log_id: int, kind: str) -> Path:
    return _thumbs_dir() / f"{log_id}_{kind}.bin"


def detect_image_mime(data: bytes) -> Optional[str]:
    """Identify image MIME type from magic bytes so XML/HTML errors are never cached."""
    if len(data) < 12:
        return None
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    return None


def _download_image(url: str, timeout: int = 10) -> Optional[bytes]:
    if not url or not url.startswith(("http://", "https://")):
        return None
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "bambu_network_agent/01.09.05.01",
            "Accept": "image/*,*/*;q=0.8",
        },
    )
    ctx = ssl.create_default_context()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            if getattr(resp, "status", 200) != 200:
                return None
            data = resp.read(MAX_IMAGE_BYTES + 1)
            if len(data) > MAX_IMAGE_BYTES:
                return None
            if not detect_image_mime(data):
                return None
            return data
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, ValueError, OSError):
        return None


def save_cached_photo(log_id: int, kind: str, data: bytes) -> Optional[str]:
    mime = detect_image_mime(data)
    if kind not in VALID_KINDS or not mime:
        return None
    path = _thumb_path(log_id, kind)
    tmp = path.with_suffix(".tmp")
    try:
        tmp.write_bytes(data)
        tmp.replace(path)
        return mime
    except OSError:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        return None


def read_cached_photo(log_id: int, kind: str) -> Optional[Tuple[bytes, str]]:
    if kind not in VALID_KINDS:
        return None
    path = _thumb_path(log_id, kind)
    if not path.is_file():
        return None
    try:
        data = path.read_bytes()
    except OSError:
        return None
    mime = detect_image_mime(data)
    if not mime:
        try:
            path.unlink(missing_ok=True)
        except OSError:
            pass
        return None
    return data, mime


def delete_log_cached_photos(log_id: int) -> None:
    for kind in VALID_KINDS:
        try:
            _thumb_path(log_id, kind).unlink(missing_ok=True)
        except OSError:
            pass


def _extract_urls_from_log(row: PrintLog) -> Dict[str, Optional[str]]:
    raw = {}
    if row.raw_cloud_json:
        try:
            raw = json.loads(row.raw_cloud_json) or {}
        except ValueError:
            raw = {}
    ct = raw.get("cloud_task") if isinstance(raw.get("cloud_task"), dict) else {}
    cover = (
        str(ct.get("cover") or "").strip()
        or str(row.cover_url or "").strip()
        or None
    )
    snapshot = (
        str(ct.get("snapShot") or ct.get("snapshot") or "").strip()
        or None
    )
    return {"cover": cover, "snapshot": snapshot}


def _cache_photo_from_url(log_id: int, kind: str, url: Optional[str]) -> Optional[Tuple[bytes, str]]:
    if not url:
        return None
    existing = read_cached_photo(log_id, kind)
    if existing:
        return existing
    data = _download_image(url)
    if not data:
        return None
    mime = save_cached_photo(log_id, kind, data)
    if not mime:
        return None
    return data, mime


def cache_logs_photos_bg(items: Iterable[Tuple[int, Optional[str], Optional[str]]]) -> None:
    """Download fresh plate covers and snapshots right after cloud sync while URLs are valid."""
    todo: List[Tuple[int, str, str]] = []
    for log_id, cover_url, snapshot_url in items:
        if cover_url and not read_cached_photo(log_id, "cover"):
            todo.append((log_id, "cover", cover_url))
        if snapshot_url and not read_cached_photo(log_id, "snapshot"):
            todo.append((log_id, "snapshot", snapshot_url))
    if not todo:
        return

    def _run():
        with ThreadPoolExecutor(max_workers=4) as pool:
            for log_id, kind, url in todo:
                pool.submit(_cache_photo_from_url, log_id, kind, url)

    threading.Thread(target=_run, daemon=True).start()


def _load_printer_tasks(printer: Printer, target_ext_id: Optional[str]) -> List[Dict[str, Any]]:
    """Fetch Bambu Cloud tasks with short per-printer caching so concurrent cards share one API call."""
    token = (printer.cloud_token or "").strip()
    if not token or not printer.id:
        return []

    now_ts = time.monotonic()
    with _cache_lock:
        cached = _printer_tasks_cache.get(printer.id)
        if cached and cached[0] > now_ts:
            tasks = cached[1]
            # Return cached list unless caller needs an older task that wasn't fetched yet
            if not target_ext_id or _match_task(tasks, target_ext_id, None, None) is not None or len(tasks) < 50:
                return tasks

    collected: List[Dict[str, Any]] = []
    region = printer.cloud_region or "global"
    try:
        for page in range(3):
            batch = bambu_cloud.fetch_tasks(
                token=token,
                region=region,
                device_id=printer.serial,
                limit=50,
                offset=page * 50,
            )
            if not batch:
                break
            collected.extend(batch)
            if target_ext_id and _match_task(collected, target_ext_id, None, None) is not None:
                break
            if len(batch) < 50:
                break
    except Exception as e:
        log.debug("bambu task photo refresh failed for printer %s: %s", printer.id, e)
        return collected

    with _cache_lock:
        _printer_tasks_cache[printer.id] = (time.monotonic() + PRINTER_TASK_CACHE_TTL_S, collected)
    return collected


def _match_task(
    tasks: List[Dict[str, Any]],
    ext_id: Optional[str],
    title: Optional[str],
    started_at: Any,
) -> Optional[Dict[str, Any]]:
    want = (ext_id or "").strip()
    if want:
        raw_want = want.split(":", 1)[1] if ":" in want else want
        for t in tasks:
            tid = str(t.get("id") or "").strip()
            sid = str(t.get("subtaskId") or "").strip()
            if (want.startswith("cloud:") and tid == raw_want) or (
                want.startswith("subtask:") and sid == raw_want
            ) or (tid and tid == raw_want) or (sid and sid == raw_want):
                return t
    if title and started_at:
        ref = started_at.replace(tzinfo=timezone.utc) if getattr(started_at, "tzinfo", None) is None else started_at
        for t in tasks:
            t_title = str(t.get("title") or t.get("designTitle") or t.get("subtaskName") or "").strip()
            if t_title != title:
                continue
            s_raw = t.get("startTime")
            if isinstance(s_raw, str):
                try:
                    dt_s = s_raw.strip()
                    if dt_s.endswith("Z"):
                        dt_s = dt_s[:-1] + "+00:00"
                    from datetime import datetime

                    dt = datetime.fromisoformat(dt_s)
                    if dt.tzinfo is None:
                        dt = dt.replace(tzinfo=timezone.utc)
                    if abs((dt - ref).total_seconds()) < 1800:
                        return t
                except ValueError:
                    pass
    return None


def _refresh_log_from_cloud(session: Session, row: PrintLog) -> Optional[Dict[str, Optional[str]]]:
    if not row.printer_id:
        return None
    printer = session.get(Printer, row.printer_id)
    if not printer or not (printer.cloud_token or "").strip():
        return None
    tasks = _load_printer_tasks(printer, row.external_job_id)
    if not tasks:
        return None
    task = _match_task(tasks, row.external_job_id, row.title, row.started_at or row.created_at)
    if not task:
        return None

    cover = str(task.get("cover") or "").strip() or None
    snapshot = str(task.get("snapShot") or task.get("snapshot") or "").strip() or None
    if cover:
        row.cover_url = cover
    try:
        blob = json.loads(row.raw_cloud_json) if row.raw_cloud_json else {}
        if not isinstance(blob, dict):
            blob = {}
    except ValueError:
        blob = {}
    blob["cloud_task"] = task
    row.raw_cloud_json = json.dumps(blob, default=str)
    session.add(row)
    session.commit()
    return {"cover": cover, "snapshot": snapshot}


def get_log_photo_bytes(session: Session, row: PrintLog, kind: str) -> Optional[Tuple[bytes, str]]:
    """Return `(bytes, mime)` for a PrintLog cover or snapshot, refreshing expired Bambu S3 URLs."""
    if kind not in VALID_KINDS or not row.id:
        return None

    cached = read_cached_photo(row.id, kind)
    if cached:
        return cached

    with _cache_lock:
        neg_until = _neg_cache.get((row.id, kind), 0.0)
        if neg_until > time.monotonic():
            return None

    urls = _extract_urls_from_log(row)
    res = _cache_photo_from_url(row.id, kind, urls.get(kind))
    if res:
        # Warm the sibling photo too if stored URL is fresh
        other = "snapshot" if kind == "cover" else "cover"
        if urls.get(other) and not read_cached_photo(row.id, other):
            _cache_photo_from_url(row.id, other, urls.get(other))
        return res

    # Stored pre-signed S3 URL is missing or expired -> refresh directly from Bambu Cloud
    refreshed = _refresh_log_from_cloud(session, row)
    if refreshed:
        other = "snapshot" if kind == "cover" else "cover"
        if refreshed.get(other):
            _cache_photo_from_url(row.id, other, refreshed.get(other))
        res = _cache_photo_from_url(row.id, kind, refreshed.get(kind))
        if res:
            return res

    with _cache_lock:
        _neg_cache[(row.id, kind)] = time.monotonic() + NEG_CACHE_TTL_S
    return None
